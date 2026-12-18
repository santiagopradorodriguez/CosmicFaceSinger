/**
 * Clean wrapper around @mediapipe/tasks-vision FaceLandmarker for real-time webcam tracking.
 * Loads WASM and face_landmarker.task from official CDN with graceful error handling for
 * missing webcams, denied permissions, or offline environments.
 */

import { OneEuroLandmarkFilter3D } from './oneEuroFilter';
import { ProcrustesKabschHeadFrame, type HeadPoseAngles } from './procrustesKabsch';
import {
  extractAnatomicalDistancesMm,
  extractEyebrowLift,
  FacialChannelExtractor,
  type Channels6,
} from './facialChannels';

export interface WebcamLandmarkFrame {
  detected: boolean;
  timestampMs: number;
  width: number;
  height: number;
  landmarks2d: Array<[number, number]>;
  channels6: Channels6;
  kinematicNormS: number;
  jawOpen: number;
  smileWidth: number;
  lipRoundness: number;
  eyebrowLift: number;
  headPose: HeadPoseAngles;
  calibrated: boolean;
  fps: number;
}

const MEDIAPIPE_WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm';
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export class WebcamFaceTracker {
  private landmarker: {
    detectForVideo: (
      video: HTMLVideoElement,
      timestampMs: number
    ) => { faceLandmarks?: Array<Array<{ x: number; y: number; z: number }>> };
    close: () => void;
  } | null = null;

  private stream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private running = false;
  private lastVideoTime = -1;
  private lastFrameMs = 0;
  private fpsEma = 0;

  private readonly oneEuro2d = new OneEuroLandmarkFilter3D({ fMin: 0.85, beta: 0.055, fD: 1.0 });
  private readonly oneEuro3d = new OneEuroLandmarkFilter3D({ fMin: 0.85, beta: 0.055, fD: 1.0 });
  private readonly procrustes = new ProcrustesKabschHeadFrame();
  public readonly channelExtractor = new FacialChannelExtractor(28);

  public isActive(): boolean {
    return this.running && this.landmarker !== null && this.videoEl !== null;
  }

  public calibrateRest(): void {
    this.oneEuro2d.reset();
    this.oneEuro3d.reset();
    this.procrustes.reset();
    this.channelExtractor.calibrateRest();
  }

  public async start(videoElement: HTMLVideoElement): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Webcam API (getUserMedia) is not available in this browser.');
    }

    // Request camera first so permission errors fail fast
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Camera access denied or unavailable: ${msg}`);
    }

    videoElement.srcObject = this.stream;
    videoElement.muted = true;
    videoElement.playsInline = true;
    await videoElement.play();
    this.videoEl = videoElement;

    try {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_CDN);
      this.landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: FACE_LANDMARKER_MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    } catch {
      // Retry with CPU delegate if WebGL/GPU delegate is unavailable
      try {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_CDN);
        this.landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: FACE_LANDMARKER_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: false,
        });
      } catch (err) {
        this.stop();
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Failed to initialize MediaPipe FaceLandmarker: ${msg}`);
      }
    }

    this.oneEuro2d.reset();
    this.oneEuro3d.reset();
    this.procrustes.reset();
    this.channelExtractor.calibrateRest();
    this.lastVideoTime = -1;
    this.running = true;
  }

  public detectFrame(nowMs = performance.now()): WebcamLandmarkFrame | null {
    if (!this.running || !this.landmarker || !this.videoEl) return null;
    const video = this.videoEl;
    if (video.readyState < 2) return null;

    if (video.currentTime === this.lastVideoTime) return null;
    this.lastVideoTime = video.currentTime;

    const dtMs = this.lastFrameMs > 0 ? Math.max(1, nowMs - this.lastFrameMs) : 33.3;
    this.lastFrameMs = nowMs;
    const instFps = 1000 / dtMs;
    this.fpsEma = this.fpsEma === 0 ? instFps : 0.85 * this.fpsEma + 0.15 * instFps;

    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    const result = this.landmarker.detectForVideo(video, nowMs);
    const face = result.faceLandmarks?.[0];

    if (!face || face.length < 468) {
      return {
        detected: false,
        timestampMs: nowMs,
        width: w,
        height: h,
        landmarks2d: [],
        channels6: [0, 0, 0, 0, 0, 0],
        kinematicNormS: 0,
        jawOpen: 0,
        smileWidth: 0,
        lipRoundness: 0,
        eyebrowLift: 0,
        headPose: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 },
        calibrated: this.channelExtractor.calibrated,
        fps: Math.round(this.fpsEma),
      };
    }

    const tSec = nowMs / 1000.0;
    const raw2d: Array<[number, number]> = face.map((lm) => [lm.x * w, lm.y * h]);
    const raw3d: Array<[number, number, number]> = face.map((lm) => [lm.x, lm.y, lm.z]);

    const filt2d = this.oneEuro2d.filterPoints(raw2d, tSec) as Array<[number, number]>;
    const filt3d = this.oneEuro3d.filterPoints(raw3d, tSec) as Array<[number, number, number]>;

    const hf = this.procrustes.project(filt2d, filt3d, 63.0, w, tSec);
    const dist = extractAnatomicalDistancesMm(hf.rLocalMm);
    const brow = extractEyebrowLift(hf.rLocalMm, this.channelExtractor.baselineEyebrowMm);

    const ch = this.channelExtractor.update(dist, {
      escala: hf.escalaMmPx,
      protrusionLabialMm: hf.protrusionLabialMm,
      eyebrowRawMm: brow.rawMm,
    });

    // Normalized [0..1] landmarks for mirrored HUD overlay
    const norm2d: Array<[number, number]> = filt2d.map((p) => [p[0] / w, p[1] / h]);

    return {
      detected: true,
      timestampMs: nowMs,
      width: w,
      height: h,
      landmarks2d: norm2d,
      channels6: ch.channels6,
      kinematicNormS: ch.kinematicNormS,
      jawOpen: ch.jawOpen,
      smileWidth: ch.smileWidth,
      lipRoundness: ch.lipRoundness,
      eyebrowLift: ch.eyebrowLift,
      headPose: hf.headPose,
      calibrated: ch.calibrated,
      fps: Math.round(this.fpsEma),
    };
  }

  public stop(): void {
    this.running = false;
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore teardown errors
      }
      this.landmarker = null;
    }
  }
}
