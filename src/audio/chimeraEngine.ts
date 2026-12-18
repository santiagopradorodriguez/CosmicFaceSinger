import type { MusicalSettings, TractVisualState, VowelId, VowelOrRest } from '../types/contracts';
import { AudioRecorder } from './audioRecorder';
import { BackingSynth } from './backingSynth';
import { getChimeraWorkletSource } from './chimeraWorklet';
import {
  blendVowelsToChimeraArtic,
  chimeraArticToVisualState,
  getVoicePreset,
  type VoicePresetConfig,
} from './vowelToTract';

export type ChimeraEngineStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ChimeraTelemetrySnapshot {
  outRms: number;
  f0: number;
  voicing: number;
  velumPort: number;
  areas: number[];
  load: number;
}

export interface ChimeraControlFrame {
  vowelWeights: Record<VowelId, number>;
  activeVowel: VowelOrRest;
  jawOpen: number;
  lipRoundness: number;
  smileWidth: number;
  glottisFreqHz: number;
  voicing: number;
  gate: number;
  targetMidiNote: number;
  quantizedNoteName: string;
  climbProgress: number;
  vibratoDepthCents: number;
  manualOverride?: {
    tongueIndex: number;
    tongueDiameter: number;
    lipDiameter: number;
  } | null;
}

/**
 * Main-thread controller for the real CHIMERA Rust/WASM physical vocal tract
 * synthesizer running inside an AudioWorklet (zero SharedArrayBuffer required).
 */
export class ChimeraEngine {
  private ctx: AudioContext | null = null;
  private worklet: AudioWorkletNode | null = null;
  private workletBlobUrl: string | null = null;
  private masterGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private waveformBuf: Float32Array<ArrayBuffer> = new Float32Array(256);

  private readonly backing = new BackingSynth();
  private readonly recorder = new AudioRecorder();

  private status: ChimeraEngineStatus = 'idle';
  private errorMessage: string | null = null;
  private muted = false;
  private masterVolume = 0.78;
  private activePreset: VoicePresetConfig = getVoicePreset('cyber-choir');
  private telemetry: ChimeraTelemetrySnapshot = {
    outRms: 0,
    f0: 220,
    voicing: 0,
    velumPort: 0,
    areas: [],
    load: 0,
  };
  private lastSendMs = 0;

  getStatus(): ChimeraEngineStatus {
    return this.status;
  }

  getError(): string | null {
    return this.errorMessage;
  }

  isMuted(): boolean {
    return this.muted;
  }

  isRecording(): boolean {
    return this.recorder.isRecording();
  }

  getTelemetry(): ChimeraTelemetrySnapshot {
    return this.telemetry;
  }

  async init(wasmUrl?: string): Promise<void> {
    if (this.status === 'ready') {
      if (this.ctx && this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }
    if (this.status === 'loading') return;

    this.status = 'loading';
    this.errorMessage = null;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx = ctx;

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      // Master bus: voice + backing -> masterGain -> analyser -> destination & recorder
      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : this.masterVolume;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.12;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.55;
      this.waveformBuf = new Float32Array(analyser.fftSize);

      masterGain.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(ctx.destination);

      this.masterGain = masterGain;
      this.analyser = analyser;

      // Backing synth and WAV recorder
      this.backing.attach(ctx, masterGain);
      this.recorder.attach(ctx, analyser);

      // Voice bus with subtle cosmic stereo delay
      const voiceGain = ctx.createGain();
      voiceGain.gain.value = 1.0;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 1.0 - this.activePreset.reverbMix * 0.4;

      const wetGain = ctx.createGain();
      wetGain.gain.value = this.activePreset.reverbMix;

      const delayL = ctx.createDelay(1.0);
      delayL.delayTime.value = 0.24;
      const delayR = ctx.createDelay(1.0);
      delayR.delayTime.value = 0.37;
      const fbL = ctx.createGain();
      fbL.gain.value = 0.38;
      const fbR = ctx.createGain();
      fbR.gain.value = 0.36;
      const damp = ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 2600;

      voiceGain.connect(dryGain);
      dryGain.connect(masterGain);

      voiceGain.connect(delayL);
      delayL.connect(damp);
      damp.connect(delayR);
      delayL.connect(fbL);
      fbL.connect(delayR);
      delayR.connect(fbR);
      fbR.connect(delayL);
      damp.connect(wetGain);
      delayR.connect(wetGain);
      wetGain.connect(masterGain);

      this.voiceGain = voiceGain;
      this.dryGain = dryGain;
      this.wetGain = wetGain;

      // Resolve WASM asset relative to Vite base URL (GitHub Pages subpath safe)
      const base = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
      const normalizedBase = base.endsWith('/') ? base : `${base}/`;
      const resolvedUrl = wasmUrl ?? `${normalizedBase}wasm/chimera.wasm`;

      const res = await fetch(resolvedUrl);
      if (!res.ok) {
        throw new Error(`Failed to fetch CHIMERA WASM (${resolvedUrl}): HTTP ${res.status}`);
      }
      const bytes = await res.arrayBuffer();
      const mod = await WebAssembly.compile(bytes);
      if (WebAssembly.Module.imports(mod).length > 0) {
        throw new Error('CHIMERA WASM module unexpectedly requires host imports');
      }

      const workletSource = getChimeraWorkletSource();
      const blob = new Blob([workletSource], { type: 'application/javascript' });
      this.workletBlobUrl = URL.createObjectURL(blob);
      await ctx.audioWorklet.addModule(this.workletBlobUrl);

      const node = new AudioWorkletNode(ctx, 'chimera', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { module: mod },
      });

      node.port.onmessage = (ev: MessageEvent) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'telemetry') {
          this.telemetry = {
            outRms: Number(msg.outRms) || 0,
            f0: Number(msg.f0) || 220,
            voicing: Number(msg.voicing) || 0,
            velumPort: Number(msg.velumPort) || 0,
            areas: Array.isArray(msg.areas) ? msg.areas : [],
            load: Number(msg.load) || 0,
          };
        } else if (msg.type === 'ctelemetry') {
          this.telemetry = {
            ...this.telemetry,
            outRms: Number(msg.outRms) || 0,
            areas: Array.isArray(msg.areas) ? msg.areas : [],
            load: Number(msg.load) || 0,
          };
        } else if (msg.type === 'error') {
          this.errorMessage = String(msg.message || 'CHIMERA worklet error');
        }
      };

      node.connect(voiceGain);
      this.worklet = node;
      this.status = 'ready';

      // Apply initial preset
      this.setVoicePreset(this.activePreset.id);
    } catch (err) {
      this.status = 'error';
      this.errorMessage = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  applySettings(settings: MusicalSettings): void {
    this.masterVolume = Math.max(0, Math.min(1, settings.masterVolume));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
    if (settings.voicePresetId !== this.activePreset.id) {
      this.setVoicePreset(settings.voicePresetId);
    }
    this.backing.update({
      enabled: settings.backingEnabled && !this.muted,
      bpm: settings.backingBpm,
      volume: settings.backingVolume,
      rootMidi: settings.rootMidi,
      scaleId: settings.scaleId,
    });
  }

  setVoicePreset(presetId: string): void {
    const preset = getVoicePreset(presetId);
    this.activePreset = preset;

    if (this.ctx && this.wetGain && this.dryGain) {
      const now = this.ctx.currentTime;
      this.wetGain.gain.setTargetAtTime(preset.reverbMix, now, 0.08);
      this.dryGain.gain.setTargetAtTime(1 - preset.reverbMix * 0.4, now, 0.08);
    }

    if (!this.worklet) return;
    if (preset.kind === 'human') {
      this.worklet.port.postMessage({ type: 'creature', id: 'human' });
      this.worklet.port.postMessage({
        type: 'body',
        body: preset.body ?? { female: 0.5, child: 0.0 },
      });
    } else if (preset.creatureId) {
      this.worklet.port.postMessage({
        type: 'creature',
        id: preset.creatureId,
        params: {},
      });
    }
  }

  /**
   * Sends the live blended articulators, glottis pitch, and gate to Chimera,
   * and returns the synchronized TractVisualState for CosmicPuppetCanvas.
   */
  updateControlFrame(frame: ChimeraControlFrame): TractVisualState {
    const artic = blendVowelsToChimeraArtic({
      vowelWeights: frame.vowelWeights,
      activeVowel: frame.activeVowel,
      jawOpen: frame.jawOpen,
      lipRoundness: frame.lipRoundness,
      smileWidth: frame.smileWidth,
      manualOverride: frame.manualOverride,
    });

    const preset = this.activePreset;
    const pitchScale = Math.pow(2, preset.pitchOffsetSemitones / 12);
    const f0 = Math.max(55, Math.min(1200, frame.glottisFreqHz * pitchScale));

    // Read waveform and RMS from analyser if running
    let waveform: number[] | undefined;
    let analyserRms = 0;
    if (this.analyser) {
      this.analyser.getFloatTimeDomainData(this.waveformBuf);
      const step = Math.max(1, Math.floor(this.waveformBuf.length / 96));
      const sampled: number[] = [];
      let sumSq = 0;
      for (let i = 0; i < this.waveformBuf.length; i += step) {
        const s = this.waveformBuf[i];
        sampled.push(s);
        sumSq += s * s;
      }
      analyserRms = Math.sqrt(sumSq / Math.max(1, sampled.length));
      waveform = sampled;
    }

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.worklet && this.status === 'ready' && nowMs - this.lastSendMs >= 12) {
      this.lastSendMs = nowMs;
      if (preset.kind === 'human') {
        this.worklet.port.postMessage({
          type: 'artic',
          values: artic,
          tipFree: true,
        });
        this.worklet.port.postMessage({
          type: 'source',
          values: {
            f0,
            voiced: frame.voicing > 0.1,
            pressure: 0.45 + frame.gate * 0.45,
            breathiness: preset.breathiness,
            tension: preset.tension,
            brightness: preset.brightness,
            roughness: preset.roughness,
            vibratoDepth: frame.vibratoDepthCents,
            vibratoRate: 5.4,
          },
        });
        this.worklet.port.postMessage({
          type: 'gate',
          level: this.muted ? 0 : Math.max(0, Math.min(1, frame.gate)),
        });
      } else {
        // Creature mode: map normalized pitch + openness to creature params and trigger gate
        const pitchNorm = Math.max(0, Math.min(1, (Math.log2(f0 / 80)) / 3.5));
        this.worklet.port.postMessage({
          type: 'cparams',
          values: {
            pitch: f0,
            tension: 0.3 + pitchNorm * 0.6,
            pressure: 0.2 + frame.gate * 0.8,
            aperture: Math.max(0.1, Math.min(1, artic.lipAp / 2.0)),
          },
        });
        this.worklet.port.postMessage({
          type: 'gate',
          level: this.muted ? 0 : Math.max(0, Math.min(1, frame.gate)),
        });
      }
    }

    // Normalize Chimera tube cross-sectional areas (0..1) if telemetry arrived
    let tractProfile: number[] | undefined;
    if (this.telemetry.areas.length > 0) {
      let maxA = 0.01;
      for (let i = 0; i < this.telemetry.areas.length; i++) {
        if (this.telemetry.areas[i] > maxA) maxA = this.telemetry.areas[i];
      }
      tractProfile = this.telemetry.areas.map((a) => Math.max(0, Math.min(1, a / maxA)));
    }

    const amplitudeRms = Math.max(
      Math.min(1, analyserRms * 3.2),
      Math.min(1, this.telemetry.outRms * 3.2),
      frame.voicing > 0.1 ? frame.gate * 0.28 : 0,
    );

    return chimeraArticToVisualState(artic, {
      glottisFreqHz: f0,
      voicing: frame.voicing,
      amplitudeRms,
      activeVowel: frame.activeVowel,
      vowelWeights: frame.vowelWeights,
      targetMidiNote: frame.targetMidiNote,
      quantizedNoteName: frame.quantizedNoteName,
      climbProgress: frame.climbProgress,
      tractProfile,
      waveform,
    });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.025,
      );
    }
    if (this.worklet && muted) {
      this.worklet.port.postMessage({ type: 'gate', level: 0 });
    }
  }

  panic(): void {
    this.setMuted(true);
    this.backing.stop();
    if (this.worklet) {
      this.worklet.port.postMessage({ type: 'gate', level: 0 });
      this.worklet.port.postMessage({ type: 'stopCall' });
    }
  }

  startRecording(): void {
    this.recorder.start();
  }

  stopRecordingAndDownload(filename?: string): Blob {
    const blob = this.recorder.stop();
    this.recorder.downloadLast(blob, filename);
    return blob;
  }

  dispose(): void {
    this.backing.dispose();
    this.recorder.dispose();
    if (this.worklet) {
      try {
        this.worklet.disconnect();
      } catch {
        // ignore
      }
      this.worklet = null;
    }
    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
    if (this.voiceGain) {
      this.voiceGain.disconnect();
      this.voiceGain = null;
    }
    if (this.wetGain) {
      this.wetGain.disconnect();
      this.wetGain = null;
    }
    if (this.dryGain) {
      this.dryGain.disconnect();
      this.dryGain = null;
    }
    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }
    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.status = 'idle';
  }
}
