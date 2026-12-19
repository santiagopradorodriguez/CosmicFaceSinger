/**
 * Clean wrapper around @mediapipe/tasks-vision FaceLandmarker for real-time webcam tracking.
 * Ships version-matched local WASM (`./mediapipe/wasm`) with CDN fallback (`@0.10.35`),
 * mobile-safe CPU delegate, pre-acquired MediaStream support, and strict runtime guards.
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

export interface WebcamStartOptions {
  stream?: MediaStream;
  baseUrl?: string;
}

const MEDIAPIPE_WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const MOBILE_DETECT_INTERVAL_MS = 28;

export function isMobileUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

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
  private lastDetectTsMs = 0;
  private fpsEma = 0;
  private activeDelegate: 'GPU' | 'CPU' = 'CPU';
  private runtimeErrorLogged = false;
  private fallbackInProgress = false;
  private activeWasmSources: string[] = [MEDIAPIPE_WASM_CDN];
  private isMobile = false;

  private readonly oneEuro2d = new OneEuroLandmarkFilter3D({ fMin: 1.8, beta: 0.14, fD: 1.2 });
  private readonly oneEuro3d = new OneEuroLandmarkFilter3D({ fMin: 1.8, beta: 0.14, fD: 1.2 });
  private readonly procrustes = new ProcrustesKabschHeadFrame();
  public readonly channelExtractor = new FacialChannelExtractor(12);
  private lastFaceSeenMs = 0;

  public isActive(): boolean {
    return this.running && this.landmarker !== null && this.videoEl !== null;
  }

  public getDelegate(): 'GPU' | 'CPU' {
    return this.activeDelegate;
  }

  public calibrateRest(): void {
    this.oneEuro2d.reset();
    this.oneEuro3d.reset();
    this.procrustes.reset();
    this.channelExtractor.calibrateRest();
  }

  private async createLandmarkerWithSources(
    wasmSources: string[],
    delegateOrder: Array<'GPU' | 'CPU'>
  ): Promise<NonNullable<WebcamFaceTracker['landmarker']>> {
    const vision = await import('@mediapipe/tasks-vision');
    let lastErr: unknown = null;

    for (const wasmPath of wasmSources) {
      let fileset: Awaited<ReturnType<typeof vision.FilesetResolver.forVisionTasks>>;
      try {
        fileset = await vision.FilesetResolver.forVisionTasks(wasmPath);
      } catch (err) {
        lastErr = err;
        continue;
      }

      for (const delegate of delegateOrder) {
        try {
          const lm = await vision.FaceLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: FACE_LANDMARKER_MODEL_URL,
              delegate,
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: false,
            outputFacialTransformationMatrixes: false,
            minFaceDetectionConfidence: 0.5,
            minFacePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
          this.activeDelegate = delegate;
          return lm;
        } catch (err) {
          lastErr = err;
        }
      }
    }

    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    throw new Error(`Failed to initialize MediaPipe FaceLandmarker: ${msg}`);
  }

  private switchToCpuFallback(): void {
    if (this.fallbackInProgress || !this.running) return;
    this.fallbackInProgress = true;
    const old = this.landmarker;
    this.landmarker = null;
    if (old) {
      try {
        old.close();
      } catch {
        // Ignore teardown errors
      }
    }

    this.createLandmarkerWithSources(this.activeWasmSources, ['CPU'])
      .then((lm) => {
        if (this.running) {
          this.landmarker = lm;
          this.lastVideoTime = -1;
        } else {
          try {
            lm.close();
          } catch {
            // Ignore teardown errors
          }
        }
      })
      .catch((err) => {
        console.warn('[WebcamFaceTracker] CPU fallback failed:', err);
      })
      .finally(() => {
        this.fallbackInProgress = false;
      });
  }

  public async start(videoElement: HTMLVideoElement, options?: WebcamStartOptions): Promise<void> {
    this.stop();
    this.isMobile = isMobileUserAgent();
    this.runtimeErrorLogged = false;

    const rawBase =
      options?.baseUrl ??
      (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : './');
    const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    const localWasm = `${normalizedBase}mediapipe/wasm`;
    this.activeWasmSources = [localWasm, MEDIAPIPE_WASM_CDN];

    if (options?.stream) {
      this.stream = options.stream;
    } else {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Webcam API (getUserMedia) is not available in this browser.');
      }
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: this.isMobile ? 320 : 640 },
            height: { ideal: this.isMobile ? 240 : 480 },
            facingMode: 'user',
          },
          audio: false,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Camera access denied or unavailable: ${msg}`);
      }
    }

    videoElement.srcObject = this.stream;
    videoElement.muted = true;
    videoElement.playsInline = true;
    videoElement.setAttribute('playsinline', 'true');
    videoElement.setAttribute('webkit-playsinline', 'true');
    try {
      await videoElement.play();
    } catch (err) {
      // On some mobile browsers play() may reject briefly while metadata settles;
      // continue if the stream is live, otherwise surface the error.
      if (!this.stream.active) {
        this.stop();
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Could not start camera playback: ${msg}`);
      }
    }
    this.videoEl = videoElement;

    const delegateOrder: Array<'GPU' | 'CPU'> = ['GPU', 'CPU'];
    try {
      this.landmarker = await this.createLandmarkerWithSources(
        this.activeWasmSources,
        delegateOrder
      );
    } catch (err) {
      this.stop();
      throw err;
    }

    this.oneEuro2d.reset();
    this.oneEuro3d.reset();
    this.procrustes.reset();
    this.channelExtractor.calibrateRest();
    this.lastVideoTime = -1;
    this.lastFrameMs = 0;
    this.lastDetectTsMs = 0;
    this.lastFaceSeenMs = 0;
    this.fpsEma = 0;
    this.running = true;
  }

  public detectFrame(nowMs = performance.now()): WebcamLandmarkFrame | null {
    if (!this.running || !this.landmarker || !this.videoEl) return null;
    const video = this.videoEl;
    if (
      video.readyState < 2 ||
      video.videoWidth <= 0 ||
      video.videoHeight <= 0 ||
      video.paused ||
      video.ended
    ) {
      return null;
    }

    if (this.isMobile && this.lastFrameMs > 0 && nowMs - this.lastFrameMs < MOBILE_DETECT_INTERVAL_MS) {
      return null;
    }

    if (video.currentTime === this.lastVideoTime) return null;
    this.lastVideoTime = video.currentTime;

    const dtMs = this.lastFrameMs > 0 ? Math.max(1, nowMs - this.lastFrameMs) : 33.3;
    this.lastFrameMs = nowMs;
    const instFps = 1000 / dtMs;
    this.fpsEma = this.fpsEma === 0 ? instFps : 0.85 * this.fpsEma + 0.15 * instFps;

    const w = video.videoWidth;
    const h = video.videoHeight;
    const tsMs = Math.max(this.lastDetectTsMs + 1, Math.floor(nowMs));
    this.lastDetectTsMs = tsMs;

    let result: { faceLandmarks?: Array<Array<{ x: number; y: number; z: number }>> };
    try {
      result = this.landmarker.detectForVideo(video, tsMs);
    } catch (err) {
      if (!this.runtimeErrorLogged) {
        this.runtimeErrorLogged = true;
        console.warn(`[WebcamFaceTracker] detectForVideo error on ${this.activeDelegate}:`, err);
      }
      if (this.activeDelegate === 'GPU') {
        this.switchToCpuFallback();
      }
      return null;
    }

    const face = result.faceLandmarks?.[0];

    if (!face || face.length < 468) {
      return {
        detected: false,
        timestampMs: tsMs,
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

    const tSec = tsMs / 1000.0;
    // Reset adaptive filters if the face was lost for > 300 ms so landmarks snap back instantly
    if (this.lastFaceSeenMs > 0 && tsMs - this.lastFaceSeenMs > 300) {
      this.oneEuro2d.reset();
      this.oneEuro3d.reset();
    }
    this.lastFaceSeenMs = tsMs;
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
      timestampMs: tsMs,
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
    this.fallbackInProgress = false;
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
