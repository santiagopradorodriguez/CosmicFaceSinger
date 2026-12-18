import type { MusicalSettings, TractVisualState, VowelId, VowelOrRest } from '../types/contracts';
import { VOWEL_IDS } from '../types/contracts';
import { AudioRecorder } from './audioRecorder';
import { BackingSynth } from './backingSynth';
import { getChimeraWorkletSource } from './chimeraWorklet';
import {
  blendVowelsToChimeraArtic,
  chimeraArticToVisualState,
  getVoicePreset,
  type VoicePresetConfig,
} from './vowelToTract';

export type ChimeraEngineStatus = 'idle' | 'loading' | 'ready' | 'fallback' | 'error';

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

const FALLBACK_FORMANTS: Record<VowelId, [number, number, number]> = {
  A: [730, 1450, 2550],
  E: [470, 1995, 2590],
  I: [335, 2225, 2900],
  O: [500, 915, 2310],
  U: [380, 995, 2240],
};

interface FallbackFormantSynth {
  osc: OscillatorNode;
  subOsc: OscillatorNode;
  filters: BiquadFilterNode[];
  gains: GainNode[];
  outGain: GainNode;
}

/**
 * Main-thread controller for the real CHIMERA Rust/WASM physical vocal tract
 * synthesizer running inside an AudioWorklet (zero SharedArrayBuffer required).
 * Includes an automatic lightweight 3-formant WebAudio fallback if AudioWorklet
 * or WASM instantiation is unavailable on a restricted mobile browser/WebView.
 */
export class ChimeraEngine {
  private ctx: AudioContext | null = null;
  private worklet: AudioWorkletNode | null = null;
  private workletBlobUrl: string | null = null;
  private fallbackSynth: FallbackFormantSynth | null = null;
  private fallbackActive = false;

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

  isFallbackMode(): boolean {
    return this.fallbackActive;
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

  ensureResumed(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Will retry on next user gesture if blocked
      });
    }
  }

  async init(wasmUrl?: string): Promise<void> {
    if (this.status === 'ready' || this.status === 'fallback') {
      if (this.ctx && this.ctx.state === 'suspended') {
        try {
          await this.ctx.resume();
        } catch {
          // ignore resume rejection on background tabs
        }
      }
      return;
    }
    if (this.status === 'loading') return;

    this.status = 'loading';
    this.errorMessage = null;
    this.fallbackActive = false;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx = ctx;

      // Resume IMMEDIATELY inside the user gesture turn before any async fetch
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          // Will retry on next user gesture if blocked
        });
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

      // Attempt real CHIMERA AudioWorklet + WASM
      try {
        await this.initChimeraWorklet(ctx, voiceGain, wasmUrl);
        this.status = 'ready';
        this.fallbackActive = false;
        this.setVoicePreset(this.activePreset.id);
      } catch (workletErr) {
        const reason = workletErr instanceof Error ? workletErr.message : String(workletErr);
        console.warn('[ChimeraEngine] Worklet unavailable, activating formant fallback:', reason);
        this.errorMessage = `Fallback vocal activo (${reason})`;
        this.activateFallbackSynth(ctx, voiceGain);
        this.status = 'fallback';
        this.fallbackActive = true;
      }
    } catch (err) {
      this.status = 'error';
      this.errorMessage = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  private async initChimeraWorklet(
    ctx: AudioContext,
    voiceGain: GainNode,
    wasmUrl?: string,
  ): Promise<void> {
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
      throw new Error('AudioWorklet not supported');
    }

    const base = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const resolvedUrl = wasmUrl ?? `${normalizedBase}wasm/chimera.wasm`;

    const res = await fetch(resolvedUrl);
    if (!res.ok) {
      throw new Error(`CHIMERA WASM fetch HTTP ${res.status}`);
    }
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength < 1000) {
      throw new Error('CHIMERA WASM payload too small');
    }

    const workletSource = getChimeraWorkletSource();
    const blob = new Blob([workletSource], { type: 'application/javascript' });
    this.workletBlobUrl = URL.createObjectURL(blob);
    await ctx.audioWorklet.addModule(this.workletBlobUrl);

    // Pass a cloned ArrayBuffer (NOT WebAssembly.Module) to avoid iOS Safari DataCloneError
    const wasmBytesCopy = bytes.slice(0);
    const node = new AudioWorkletNode(ctx, 'chimera', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { wasmBytes: wasmBytesCopy },
    });

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('CHIMERA worklet init timeout'));
        }
      }, 6000);

      node.port.onmessage = (ev: MessageEvent) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'ready' && !settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
          return;
        }
        if (msg.type === 'error') {
          const errMsg = String(msg.message || 'CHIMERA worklet error');
          this.errorMessage = errMsg;
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(new Error(errMsg));
          }
          return;
        }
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
        }
      };
    });

    node.connect(voiceGain);
    this.worklet = node;
  }

  private activateFallbackSynth(ctx: AudioContext, destination: AudioNode): void {
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 220;

    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.value = 110;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.25;

    const freqs = FALLBACK_FORMANTS.A;
    const qs = [8, 10, 12];
    const weights = [0.65, 0.45, 0.22];
    const filters: BiquadFilterNode[] = [];
    const gains: GainNode[] = [];

    for (let i = 0; i < 3; i++) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freqs[i];
      bp.Q.value = qs[i];

      const fg = ctx.createGain();
      fg.gain.value = weights[i];

      osc.connect(bp);
      subOsc.connect(subGain);
      subGain.connect(bp);
      bp.connect(fg);
      fg.connect(outGain);

      filters.push(bp);
      gains.push(fg);
    }

    outGain.connect(destination);
    osc.start();
    subOsc.start();

    this.fallbackSynth = { osc, subOsc, filters, gains, outGain };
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

    if (!this.worklet || this.fallbackActive) return;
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
   * Sends the live blended articulators, glottis pitch, and gate to Chimera
   * (or the fallback 3-formant synth), and returns the synchronized TractVisualState.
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
    if (frame.gate > 0.05 && this.ctx && this.ctx.state === 'suspended') {
      this.ensureResumed();
    }
    if (this.fallbackActive && this.fallbackSynth && this.ctx) {
      const now = this.ctx.currentTime;
      const fs = this.fallbackSynth;
      fs.osc.frequency.setTargetAtTime(f0, now, 0.015);
      fs.subOsc.frequency.setTargetAtTime(f0 * 0.5, now, 0.015);

      let total = 0;
      let f1 = 0;
      let f2 = 0;
      let f3 = 0;
      for (const v of VOWEL_IDS) {
        const w = Math.max(0, frame.vowelWeights[v] ?? 0);
        total += w;
        f1 += FALLBACK_FORMANTS[v][0] * w;
        f2 += FALLBACK_FORMANTS[v][1] * w;
        f3 += FALLBACK_FORMANTS[v][2] * w;
      }
      if (total > 1e-4) {
        f1 /= total;
        f2 /= total;
        f3 /= total;
      } else {
        const fallbackKey: VowelId = frame.activeVowel === '---' ? 'A' : frame.activeVowel;
        [f1, f2, f3] = FALLBACK_FORMANTS[fallbackKey];
      }
      const formantScale = preset.body ? 1 + preset.body.female * 0.14 + preset.body.child * 0.25 : 1;
      fs.filters[0].frequency.setTargetAtTime(f1 * formantScale, now, 0.025);
      fs.filters[1].frequency.setTargetAtTime(f2 * formantScale, now, 0.025);
      fs.filters[2].frequency.setTargetAtTime(f3 * formantScale, now, 0.025);
      const level = this.muted ? 0 : Math.max(0, Math.min(1, frame.gate)) * 0.42;
      fs.outGain.gain.setTargetAtTime(level, now, 0.02);
    } else if (this.worklet && this.status === 'ready' && nowMs - this.lastSendMs >= 16) {
      this.lastSendMs = nowMs;
      const clampedGate = Math.max(0, Math.min(1, frame.gate));
      const mouthOpen = Math.max(0.05, Math.min(1, artic.lipAp / 2.0));
      if (preset.kind === 'human') {
        const pressureCmH2O = Math.max(2, Math.min(22, 6.5 + clampedGate * 7.5));
        const isVoiced = frame.voicing > 0.1 || clampedGate > 0.05;
        this.worklet.port.postMessage({
          type: 'artic',
          values: artic,
          tipFree: true,
        });
        this.worklet.port.postMessage({
          type: 'source',
          values: {
            f0,
            glide: 0.025,
            voiced: isVoiced,
            pressure: pressureCmH2O,
            breathiness: preset.breathiness,
            tension: preset.tension,
            brightness: preset.brightness,
            roughness: preset.roughness,
            vibratoDepth: Math.max(0, Math.min(120, frame.vibratoDepthCents)),
            vibratoRate: 5.4,
          },
        });
        this.worklet.port.postMessage({
          type: 'gate',
          level: this.muted ? 0 : clampedGate,
        });
      } else {
        const cvalues: Record<string, number> = { pitch: f0 };
        if (preset.creatureId === 'songbird') {
          cvalues.pitch = Math.max(400, Math.min(4500, f0 * 2.5));
          cvalues.pressure = 0.35 + clampedGate * 0.45;
          cvalues.drive = 0.55 + clampedGate * 0.3;
          cvalues.gape = mouthOpen;
          cvalues.tension = 0.55;
        } else if (preset.creatureId === 'seal') {
          cvalues.pitch = Math.max(80, Math.min(900, f0));
          cvalues.pressure = 7 + clampedGate * 7;
          cvalues.mouth = mouthOpen;
          cvalues.bright = preset.brightness;
        } else if (preset.creatureId === 'alligator') {
          cvalues.pitch = Math.max(40, Math.min(300, f0 * 0.6));
          cvalues.pressure = 7 + clampedGate * 7;
          cvalues.mouth = mouthOpen;
          cvalues.chaos = 0.18;
        } else if (preset.creatureId === 'elephant') {
          cvalues.mode = 0;
          cvalues.pitch = Math.max(18, Math.min(80, f0 * 0.22));
          cvalues.lipPitch = Math.max(120, Math.min(700, f0 * 1.4));
          cvalues.pressure = 9 + clampedGate * 6;
          cvalues.trunk = mouthOpen;
        }
        this.worklet.port.postMessage({
          type: 'cparams',
          values: cvalues,
        });
        this.worklet.port.postMessage({
          type: 'gate',
          level: this.muted ? 0 : clampedGate,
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
    if (this.fallbackSynth && this.ctx && muted) {
      this.fallbackSynth.outGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
  }

  panic(): void {
    this.setMuted(true);
    this.backing.stop();
    if (this.worklet) {
      this.worklet.port.postMessage({ type: 'gate', level: 0 });
      this.worklet.port.postMessage({ type: 'stopCall' });
    }
    if (this.fallbackSynth && this.ctx) {
      this.fallbackSynth.outGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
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
    if (this.fallbackSynth) {
      try {
        this.fallbackSynth.osc.stop();
        this.fallbackSynth.subOsc.stop();
        this.fallbackSynth.osc.disconnect();
        this.fallbackSynth.subOsc.disconnect();
        this.fallbackSynth.outGain.disconnect();
      } catch {
        // ignore
      }
      this.fallbackSynth = null;
    }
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
    this.fallbackActive = false;
    this.status = 'idle';
  }
}
