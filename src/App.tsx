import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_FACIAL_FRAME,
  DEFAULT_MUSICAL_SETTINGS,
  DEFAULT_TRACT_VISUAL,
  FacialFrameState,
  MidiStatus,
  MusicalSettings,
  PerformanceMode,
  ScaleId,
  TractVisualState,
  VowelId,
  VowelOrRest,
} from './types/contracts';
import { ChimeraEngine, VOICE_PRESET_OPTIONS } from './audio';
import { MusicalBrain } from './music';
import {
  GeoSupDecoder,
  isMobileUserAgent,
  ReferenceCentroid,
  ReferenceProjectionPoint,
  VirtualFaceSimulator,
  WebcamFaceTracker,
} from './vision';
import { LaunchOverlay } from './ui/components/LaunchOverlay';
import { TopControlBar } from './ui/components/TopControlBar';
import { CameraHudPanel } from './ui/components/CameraHudPanel';
import { MusicalControlsPanel } from './ui/components/MusicalControlsPanel';
import { CyberKeyboardDock } from './ui/components/CyberKeyboardDock';
import { ArchitectureDrawer } from './ui/components/ArchitectureDrawer';
import { CosmicPuppetCanvas } from './ui/components/CosmicPuppetCanvas';
import { LatentRadarCanvas } from './ui/components/LatentRadarCanvas';

const QWERTY_TO_MIDI: Record<string, number> = {
  z: 48,
  s: 49,
  x: 50,
  d: 51,
  c: 52,
  v: 53,
  g: 54,
  b: 55,
  h: 56,
  n: 57,
  j: 58,
  m: 59,
  q: 60,
  '2': 61,
  w: 62,
  '3': 63,
  e: 64,
  r: 65,
  '5': 66,
  t: 67,
  '6': 68,
  y: 69,
  '7': 70,
  u: 71,
  i: 72,
};

const EMPTY_MIDI_STATUS: MidiStatus = {
  supported: typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator,
  connected: false,
  deviceNames: [],
};

export const App: React.FC = () => {
  const [launched, setLaunched] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const [sourceMode, setSourceMode] = useState<'webcam' | 'simulator'>('simulator');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [architectureOpen, setArchitectureOpen] = useState(false);

  const [settings, setSettings] = useState<MusicalSettings>(DEFAULT_MUSICAL_SETTINGS);
  const [frameState, setFrameState] = useState<FacialFrameState>(DEFAULT_FACIAL_FRAME);
  const [tractState, setTractState] = useState<TractVisualState>(DEFAULT_TRACT_VISUAL);

  const [isRecording, setIsRecording] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [audioEngineLabel, setAudioEngineLabel] = useState('STANDBY');

  const [selectedSimVowel, setSelectedSimVowel] = useState<VowelId | null>(null);
  const [isSimHolding, setIsSimHolding] = useState(false);
  const [heldNotes, setHeldNotes] = useState<number[]>([]);
  const [midiStatus, setMidiStatus] = useState<MidiStatus>(EMPTY_MIDI_STATUS);

  const [refCentroids, setRefCentroids] = useState<ReferenceCentroid[]>([]);
  const [refPoints, setRefPoints] = useState<ReferenceProjectionPoint[]>([]);

  // Core engine refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const chimeraRef = useRef<ChimeraEngine | null>(null);
  const brainRef = useRef<MusicalBrain | null>(null);
  const decoderRef = useRef<GeoSupDecoder | null>(null);
  const simulatorRef = useRef<VirtualFaceSimulator | null>(null);
  const webcamRef = useRef<WebcamFaceTracker | null>(null);

  // Mutable loop refs (avoid recreating RAF on every state update)
  const settingsRef = useRef<MusicalSettings>(settings);
  const sourceModeRef = useRef<'webcam' | 'simulator'>(sourceMode);
  const manualVowelRef = useRef<VowelOrRest | null>(null);
  const manualHoldRef = useRef<boolean>(false);
  const manualTractRef = useRef<{
    tongueIndex: number;
    tongueDiameter: number;
    lipDiameter: number;
  } | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const lastUiSyncRef = useRef<number>(0);
  const lastCamFrameRef = useRef<FacialFrameState>(DEFAULT_FACIAL_FRAME);

  useEffect(() => {
    settingsRef.current = settings;
    chimeraRef.current?.applySettings(settings);
  }, [settings]);

  useEffect(() => {
    sourceModeRef.current = sourceMode;
  }, [sourceMode]);

  useEffect(() => {
    manualHoldRef.current = isSimHolding;
  }, [isSimHolding]);

  // Instantiate long-lived controllers once
  if (!chimeraRef.current) chimeraRef.current = new ChimeraEngine();
  if (!brainRef.current) brainRef.current = new MusicalBrain();
  if (!simulatorRef.current) simulatorRef.current = new VirtualFaceSimulator();
  if (!webcamRef.current) webcamRef.current = new WebcamFaceTracker();

  // Preload Nandu GeoSup 4D model + reference projections in background (relative URLs)
  useEffect(() => {
    let cancelled = false;
    const base = import.meta.env.BASE_URL;

    GeoSupDecoder.load(base)
      .then((decoder) => {
        if (cancelled) return;
        decoderRef.current = decoder;
        const c = decoder.getCentroids();
        if (c && c.length > 0) {
          setRefCentroids((prev) => (prev.length > 0 ? prev : c));
        }
      })
      .catch(() => {
        // Decoder will gracefully fall back to heuristic vowel weights if model fetch fails
      });

    GeoSupDecoder.loadReferenceProjections(base)
      .then((data) => {
        if (cancelled) return;
        if (data.centroids && data.centroids.length > 0) {
          setRefCentroids(data.centroids);
        }
        if (data.points && data.points.length > 0) {
          setRefPoints(data.points);
        }
      })
      .catch(() => {
        // LatentRadarCanvas ships with canonical Nandu default centroids
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Helper to update MIDI status snapshot cleanly
  const syncMidiState = useCallback(() => {
    const midi = brainRef.current?.midi;
    if (!midi) return;
    setMidiStatus(midi.getStatus());
    setHeldNotes(midi.getActiveMidiList());
  }, []);

  // Wire Web MIDI subscription
  useEffect(() => {
    const midi = brainRef.current?.midi;
    if (!midi) return;
    const unsubStatus = midi.onStatusChange(() => syncMidiState());
    const unsubOn = midi.onNoteOn(() => syncMidiState());
    const unsubOff = midi.onNoteOff(() => syncMidiState());
    return () => {
      unsubStatus();
      unsubOn();
      unsubOff();
    };
  }, [syncMidiState]);

  // Clean up hardware/audio on unmount
  useEffect(() => {
    return () => {
      webcamRef.current?.stop();
      chimeraRef.current?.dispose();
    };
  }, []);

  // Initialize audio engine + optional Web MIDI
  const initAudioAndMidi = useCallback(async () => {
    const engine = chimeraRef.current!;
    const wasmUrl = `${import.meta.env.BASE_URL}wasm/chimera.wasm`;
    await engine.init(wasmUrl);
    engine.applySettings(settingsRef.current);

    if (engine.getStatus() === 'ready' && !engine.isFallbackMode()) {
      setAudioEngineLabel('CHIMERA WASM ACTIVO');
    } else if (engine.isFallbackMode()) {
      setAudioEngineLabel('AUDIO FALLBACK');
    } else {
      setAudioEngineLabel('AUDIO STANDBY');
    }

    const midi = brainRef.current?.midi;
    if (midi) {
      await midi.init().catch(() => {
        // Web MIDI optional
      });
      syncMidiState();
    }
  }, [syncMidiState]);

  const handleStartCamera = useCallback(async () => {
    setIsStarting(true);
    setLaunchError(null);
    setCameraError(null);

    const isMobile = isMobileUserAgent();

    // 1. Grab camera stream IMMEDIATELY inside the tap gesture (before any wasm fetch)
    const streamPromise = (async (): Promise<{
      stream: MediaStream | null;
      error: string | null;
    }> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        return { stream: null, error: 'API de camara no disponible en este navegador.' };
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: isMobile ? 320 : 640 },
            height: { ideal: isMobile ? 240 : 480 },
            facingMode: 'user',
          },
          audio: false,
        });
        return { stream, error: null };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Camara no disponible.';
        return { stream: null, error: `Camara denegada o no disponible: ${msg}` };
      }
    })();

    // 2. Unlock audio + start WASM/fallback in parallel (never blocks camera/UI)
    const audioPromise = initAudioAndMidi().catch(() => {
      setAudioEngineLabel('MODO VISUAL');
    });

    const { stream: preAcquiredStream, error: cameraAcquireError } = await streamPromise;
    void audioPromise;

    setLaunched(true);

    if (!preAcquiredStream) {
      setSourceMode('simulator');
      sourceModeRef.current = 'simulator';
      setCameraError(`${cameraAcquireError ?? 'Camara no disponible.'} Usando simulador.`);
      setIsStarting(false);
      return;
    }

    setSourceMode('webcam');
    sourceModeRef.current = 'webcam';

    // Wait for <video> element to mount in DOM, then attach the pre-acquired stream
    const streamToAttach: MediaStream = preAcquiredStream;
    requestAnimationFrame(async () => {
      const videoEl = videoRef.current;
      if (!videoEl) {
        streamToAttach.getTracks().forEach((t) => t.stop());
        setCameraError('No se pudo montar el elemento de video. Usando simulador.');
        setSourceMode('simulator');
        sourceModeRef.current = 'simulator';
        setIsStarting(false);
        return;
      }
      try {
        await webcamRef.current?.start(videoEl, {
          stream: streamToAttach,
          baseUrl: import.meta.env.BASE_URL,
        });
        setCameraError(null);
      } catch (err) {
        streamToAttach.getTracks().forEach((t) => t.stop());
        const msg = err instanceof Error ? err.message : 'Error al iniciar tracker facial.';
        setCameraError(`${msg} — Usando simulador.`);
        setSourceMode('simulator');
        sourceModeRef.current = 'simulator';
      } finally {
        setIsStarting(false);
      }
    });
  }, [initAudioAndMidi]);

  const handleStartDemo = useCallback(async () => {
    setIsStarting(true);
    setLaunchError(null);
    setCameraError(null);
    try {
      await initAudioAndMidi();
    } catch {
      setAudioEngineLabel('MODO VISUAL');
    } finally {
      setSourceMode('simulator');
      sourceModeRef.current = 'simulator';
      setLaunched(true);
      setIsStarting(false);
    }
  }, [initAudioAndMidi]);

  const handleToggleSource = useCallback(async (next: 'webcam' | 'simulator') => {
    if (next === 'simulator') {
      webcamRef.current?.stop();
      setSourceMode('simulator');
      sourceModeRef.current = 'simulator';
      setCameraError(null);
      return;
    }

    setSourceMode('webcam');
    sourceModeRef.current = 'webcam';
    setCameraError(null);
    const videoEl = videoRef.current;
    if (!videoEl) return;
    try {
      await webcamRef.current?.start(videoEl, { baseUrl: import.meta.env.BASE_URL });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Camara no disponible.';
      setCameraError(`${msg} — Usando simulador.`);
      setSourceMode('simulator');
      sourceModeRef.current = 'simulator';
    }
  }, []);

  const handleCalibrateRest = useCallback(() => {
    webcamRef.current?.calibrateRest();
    simulatorRef.current?.calibrateRest();
    decoderRef.current?.resetStream();
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<MusicalSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeMode = useCallback((mode: PerformanceMode) => {
    setSettings((prev) => ({ ...prev, mode }));
  }, []);

  const handleChangePreset = useCallback((presetId: string) => {
    setSettings((prev) => ({ ...prev, voicePresetId: presetId }));
    chimeraRef.current?.setVoicePreset(presetId);
  }, []);

  const handleChangeScale = useCallback((scaleId: ScaleId) => {
    setSettings((prev) => ({ ...prev, scaleId }));
  }, []);

  const handleChangeRoot = useCallback((rootMidi: number) => {
    setSettings((prev) => ({ ...prev, rootMidi }));
  }, []);

  const handleToggleRecord = useCallback(() => {
    const engine = chimeraRef.current;
    if (!engine) return;
    if (engine.isRecording()) {
      engine.stopRecordingAndDownload();
      setIsRecording(false);
    } else {
      engine.startRecording();
      setIsRecording(true);
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    const engine = chimeraRef.current;
    if (!engine) return;
    const nextMuted = !engine.isMuted();
    engine.setMuted(nextMuted);
    if (nextMuted) engine.panic();
    setIsMuted(nextMuted);
  }, []);

  const handleSimVowelDown = useCallback((vowel: VowelId) => {
    setSelectedSimVowel(vowel);
    manualVowelRef.current = vowel;
    simulatorRef.current?.setTargetVowel(vowel, true);
  }, []);

  const handleSimVowelUp = useCallback(() => {
    if (manualHoldRef.current) return;
    setSelectedSimVowel(null);
    manualVowelRef.current = null;
    simulatorRef.current?.setTargetVowel('---', false);
  }, []);

  const handleToggleSimHold = useCallback(() => {
    setIsSimHolding((prev) => {
      const next = !prev;
      if (!next) {
        setSelectedSimVowel(null);
        manualVowelRef.current = null;
        simulatorRef.current?.setTargetVowel('---', false);
      } else {
        const target = manualVowelRef.current && manualVowelRef.current !== '---'
          ? manualVowelRef.current
          : 'A';
        setSelectedSimVowel(target);
        manualVowelRef.current = target;
        simulatorRef.current?.setTargetVowel(target, true);
      }
      return next;
    });
  }, []);

  const handleNoteDown = useCallback(
    (midi: number) => {
      brainRef.current?.midi.noteOn(midi, 0.85);
      syncMidiState();
    },
    [syncMidiState],
  );

  const handleNoteUp = useCallback(
    (midi: number) => {
      brainRef.current?.midi.noteOff(midi);
      syncMidiState();
    },
    [syncMidiState],
  );

  const handleManualTractOverride = useCallback(
    (tongueIndex: number, tongueDiameter: number, lipDiameter: number) => {
      manualTractRef.current = { tongueIndex, tongueDiameter, lipDiameter };
    },
    [],
  );

  const handleManualTractEnd = useCallback(() => {
    manualTractRef.current = null;
  }, []);

  // QWERTY keyboard bindings (Z..M / Q..I)
  useEffect(() => {
    if (!launched) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const midi = QWERTY_TO_MIDI[e.key.toLowerCase()];
      if (midi !== undefined) {
        handleNoteDown(midi);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const midi = QWERTY_TO_MIDI[e.key.toLowerCase()];
      if (midi !== undefined) {
        handleNoteUp(midi);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [launched, handleNoteDown, handleNoteUp]);

  // Main 60fps real-time DSP / Vision / Music / Puppet loop
  useEffect(() => {
    let rafId = 0;

    const tick = (nowMs: number) => {
      try {
        const prevMs = lastFrameTimeRef.current || nowMs - 16.67;
        const dtSec = Math.max(0.001, Math.min(0.1, (nowMs - prevMs) / 1000));
        lastFrameTimeRef.current = nowMs;

        const curSettings = settingsRef.current;
        const decoder = decoderRef.current;
        const brain = brainRef.current!;
        const chimera = chimeraRef.current!;

        let facialFrame: FacialFrameState;

        if (sourceModeRef.current === 'webcam' && webcamRef.current?.isActive()) {
          const cam = webcamRef.current.detectFrame(nowMs);
          if (cam) {
            let topVowel: VowelOrRest = '---';
            let vowels: Record<VowelId, number> = { A: 0, E: 0, I: 0, O: 0, U: 0 };
            let confidence = 0;
            let isArticulating = cam.kinematicNormS > 1.2;
            let latent4d: [number, number, number, number] = [0, 0, 0, 0];

            if (decoder) {
              const dec = decoder.pushStreamingSample(cam.channels6, nowMs, 0.28);
              topVowel = dec.topVowel;
              vowels = dec.vowels;
              confidence = dec.confidence;
              isArticulating = dec.isArticulating;
              latent4d = dec.latent4d;
            }

            facialFrame = {
              timestampMs: cam.timestampMs,
              detected: cam.detected,
              source: 'webcam',
              vowels,
              topVowel,
              confidence,
              isArticulating,
              kinematicNormS: cam.kinematicNormS,
              channels6: cam.channels6,
              latent4d,
              headPose: cam.headPose,
              jawOpen: cam.jawOpen,
              lipRoundness: cam.lipRoundness,
              smileWidth: cam.smileWidth,
              eyebrowLift: cam.eyebrowLift,
              calibrated: cam.calibrated,
              fps: cam.fps,
              landmarks2d: cam.landmarks2d,
            };
            lastCamFrameRef.current = facialFrame;
          } else {
            facialFrame = lastCamFrameRef.current;
          }
        } else {
          const sim = simulatorRef.current!.step(nowMs);
          let topVowel: VowelOrRest = sim.targetVowel;
          let vowels: Record<VowelId, number> = { A: 0, E: 0, I: 0, O: 0, U: 0 };
          let confidence = sim.targetVowel === '---' ? 0 : 0.96;
          let isArticulating = sim.targetVowel !== '---';
          let latent4d: [number, number, number, number] = [0, 0, 0, 0];

          if (decoder) {
            const dec = decoder.pushStreamingSample(sim.channels6, nowMs, 0.35);
            if (sim.targetVowel !== '---') {
              topVowel = dec.topVowel !== '---' ? dec.topVowel : sim.targetVowel;
              vowels = dec.vowels;
              confidence = Math.max(dec.confidence, 0.72);
              isArticulating = true;
              latent4d = dec.latent4d;
            } else {
              topVowel = '---';
              vowels = dec.vowels;
              confidence = dec.confidence;
              isArticulating = false;
              latent4d = dec.latent4d;
            }
          } else if (sim.targetVowel !== '---') {
            vowels[sim.targetVowel] = 0.95;
          }

          facialFrame = {
            timestampMs: sim.timestampMs,
            detected: sim.detected,
            source: 'simulator',
            vowels,
            topVowel,
            confidence,
            isArticulating,
            kinematicNormS: sim.kinematicNormS,
            channels6: sim.channels6,
            latent4d,
            headPose: sim.headPose,
            jawOpen: sim.jawOpen,
            lipRoundness: sim.lipRoundness,
            smileWidth: sim.smileWidth,
            eyebrowLift: sim.eyebrowLift,
            calibrated: sim.calibrated,
            fps: sim.fps,
          };
        }

        // MusicalBrain resolves pitch, Hold-Climb, Theremin, MIDI, Autotune, vibrato
        const musicOut = brain.step(
          facialFrame,
          curSettings,
          dtSec,
          manualVowelRef.current,
          manualHoldRef.current || manualTractRef.current !== null,
        );

        // Update Chimera physical vocal synth + get TractVisualState
        const vowelWeights: Record<VowelId, number> = { ...facialFrame.vowels };
        if (manualVowelRef.current && manualVowelRef.current !== '---') {
          const mv = manualVowelRef.current;
          vowelWeights.A = mv === 'A' ? 0.94 : vowelWeights.A * 0.15;
          vowelWeights.E = mv === 'E' ? 0.94 : vowelWeights.E * 0.15;
          vowelWeights.I = mv === 'I' ? 0.94 : vowelWeights.I * 0.15;
          vowelWeights.O = mv === 'O' ? 0.94 : vowelWeights.O * 0.15;
          vowelWeights.U = mv === 'U' ? 0.94 : vowelWeights.U * 0.15;
        }

        const nextTract = chimera.updateControlFrame({
          vowelWeights,
          activeVowel: musicOut.activeVowel,
          jawOpen: facialFrame.jawOpen,
          lipRoundness: facialFrame.lipRoundness,
          smileWidth: facialFrame.smileWidth,
          glottisFreqHz: musicOut.glottisFreqHz,
          voicing: musicOut.voicing,
          gate: musicOut.gate,
          targetMidiNote: musicOut.targetMidiNote,
          quantizedNoteName: musicOut.quantizedNoteName,
          climbProgress: musicOut.climbProgress,
          vibratoDepthCents: musicOut.vibratoDepthCents,
          manualOverride: manualTractRef.current,
        });

        // Sync React state at ~30 Hz for smooth HUD telemetry without overloading reconciliation
        if (nowMs - lastUiSyncRef.current >= 32) {
          lastUiSyncRef.current = nowMs;
          setFrameState(facialFrame);
          setTractState(nextTract);
        }
      } catch (err) {
        console.warn('[CosmicFaceSinger RAF tick recovered]', err);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="cfs-app">
      {!launched && (
        <LaunchOverlay
          onStartCamera={handleStartCamera}
          onStartDemo={handleStartDemo}
          isStarting={isStarting}
          errorMessage={launchError}
        />
      )}

      <TopControlBar
        settings={settings}
        voicePresets={VOICE_PRESET_OPTIONS}
        isRecording={isRecording}
        isMuted={isMuted}
        audioEngineLabel={audioEngineLabel}
        onChangeMode={handleChangeMode}
        onChangePreset={handleChangePreset}
        onChangeScale={handleChangeScale}
        onChangeRoot={handleChangeRoot}
        onToggleRecord={handleToggleRecord}
        onToggleMute={handleToggleMute}
        onOpenArchitecture={() => setArchitectureOpen(true)}
      />

      <main className="cfs-main-grid">
        <div className="cfs-col">
          <CameraHudPanel
            frame={frameState}
            sourceMode={sourceMode}
            videoRef={videoRef}
            cameraError={cameraError}
            onDismissCameraError={() => setCameraError(null)}
            selectedSimVowel={selectedSimVowel}
            isSimHolding={isSimHolding}
            onToggleSource={handleToggleSource}
            onCalibrateRest={handleCalibrateRest}
            onSimVowelDown={handleSimVowelDown}
            onSimVowelUp={handleSimVowelUp}
            onToggleSimHold={handleToggleSimHold}
          />
        </div>

        <section className="cfs-panel cfs-panel-hero" aria-label="El Muneco - Tracto Vocal">
          <div className="cfs-panel-header">
            <h2 className="cfs-panel-title">EL MUNECO // TRACTO VOCAL HOLOGRAFICO</h2>
            <div className="cfs-row" style={{ gap: 6 }}>
              <span className="cfs-badge cfs-badge-accent">{tractState.activeVowel}</span>
              <span className="cfs-badge cfs-mono">{tractState.quantizedNoteName}</span>
            </div>
          </div>
          <div className="cfs-panel-body" style={{ padding: 4 }}>
            <div className="cfs-canvas-host">
              <CosmicPuppetCanvas
                tract={tractState}
                headPose={frameState.headPose}
                confidence={frameState.confidence}
                onManualTractOverride={handleManualTractOverride}
                onManualTractEnd={handleManualTractEnd}
              />
            </div>
          </div>
        </section>

        <div className="cfs-col cfs-col-scroll">
          <section className="cfs-panel" style={{ flex: '1 1 220px', minHeight: 200 }}>
            <div className="cfs-panel-header">
              <h2 className="cfs-panel-title">RADAR LATENTE 4D (Z1, Z2)</h2>
              <span className="cfs-badge cfs-mono">
                {frameState.latent4d[0].toFixed(2)}, {frameState.latent4d[1].toFixed(2)}
              </span>
            </div>
            <div className="cfs-panel-body" style={{ padding: 4 }}>
              <div className="cfs-canvas-host">
                <LatentRadarCanvas
                  latent4d={frameState.latent4d}
                  activeVowel={tractState.activeVowel}
                  confidence={frameState.confidence}
                  isArticulating={frameState.isArticulating}
                  vowelWeights={tractState.vowelWeights}
                  centroids={refCentroids.length > 0 ? refCentroids : undefined}
                  referencePoints={refPoints.length > 0 ? refPoints : undefined}
                />
              </div>
            </div>
          </section>

          <MusicalControlsPanel
            settings={settings}
            tract={tractState}
            onUpdateSettings={handleUpdateSettings}
          />
        </div>
      </main>

      <CyberKeyboardDock
        rootMidi={settings.rootMidi}
        scaleId={settings.scaleId}
        activeNoteMidi={tractState.voicing > 0.1 ? Math.round(tractState.targetMidiNote) : null}
        heldNotes={heldNotes}
        activeVowel={tractState.activeVowel}
        midiStatus={midiStatus}
        onNoteDown={handleNoteDown}
        onNoteUp={handleNoteUp}
        onQuickVowelDown={handleSimVowelDown}
        onQuickVowelUp={handleSimVowelUp}
      />

      <ArchitectureDrawer isOpen={architectureOpen} onClose={() => setArchitectureOpen(false)} />
    </div>
  );
};

export default App;
