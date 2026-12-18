import type { ScaleId } from '../types/contracts';
import { midiToFreq, scaleDegreeToMidi } from '../music/scales';

export interface BackingConfig {
  enabled: boolean;
  bpm: number;
  volume: number;
  rootMidi: number;
  scaleId: ScaleId;
}

/**
 * Lightweight cosmic ambient pad + arpeggiator locked to the active root and scale.
 */
export class BackingSynth {
  private ctx: AudioContext | null = null;
  private outGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private padOscs: OscillatorNode[] = [];
  private padGain: GainNode | null = null;
  private arpTimer: ReturnType<typeof setInterval> | null = null;
  private stepIdx = 0;
  private config: BackingConfig = {
    enabled: false,
    bpm: 96,
    volume: 0.3,
    rootMidi: 57,
    scaleId: 'minor-pentatonic',
  };

  attach(ctx: AudioContext, destination: AudioNode): void {
    this.ctx = ctx;
    this.outGain = ctx.createGain();
    this.outGain.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 920;
    this.filter.Q.value = 1.6;
    this.filter.connect(this.outGain);
    this.outGain.connect(destination);
  }

  update(next: Partial<BackingConfig>): void {
    const prevEnabled = this.config.enabled;
    const prevBpm = this.config.bpm;
    const prevRoot = this.config.rootMidi;
    const prevScale = this.config.scaleId;

    this.config = { ...this.config, ...next };

    if (!this.ctx || !this.outGain) return;

    const now = this.ctx.currentTime;
    const targetGain = this.config.enabled ? Math.max(0, Math.min(1, this.config.volume)) * 0.45 : 0;
    this.outGain.gain.setTargetAtTime(targetGain, now, 0.12);

    if (this.config.enabled && !prevEnabled) {
      this.start();
    } else if (!this.config.enabled && prevEnabled) {
      this.stop();
    } else if (this.config.enabled) {
      if (prevBpm !== this.config.bpm) {
        this.restartArp();
      }
      if (prevRoot !== this.config.rootMidi || prevScale !== this.config.scaleId) {
        this.retunePad();
      }
    }
  }

  private start(): void {
    if (!this.ctx || !this.filter) return;
    this.stop();

    const now = this.ctx.currentTime;
    const padGain = this.ctx.createGain();
    padGain.gain.value = 0.22;
    padGain.connect(this.filter);
    this.padGain = padGain;

    const droneMidis = [
      this.config.rootMidi - 12,
      this.config.rootMidi - 12,
      scaleDegreeToMidi(2, this.config.rootMidi - 12, this.config.scaleId),
    ];
    const detunes = [-7, 7, 3];
    this.padOscs = droneMidis.map((m, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = i === 2 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(m), now);
      osc.detune.value = detunes[i];
      osc.connect(padGain);
      osc.start(now);
      return osc;
    });

    this.stepIdx = 0;
    this.restartArp();
  }

  private retunePad(): void {
    if (!this.ctx || this.padOscs.length < 3) return;
    const now = this.ctx.currentTime;
    const droneMidis = [
      this.config.rootMidi - 12,
      this.config.rootMidi - 12,
      scaleDegreeToMidi(2, this.config.rootMidi - 12, this.config.scaleId),
    ];
    for (let i = 0; i < 3; i++) {
      this.padOscs[i].frequency.setTargetAtTime(midiToFreq(droneMidis[i]), now, 0.08);
    }
  }

  private restartArp(): void {
    if (this.arpTimer !== null) {
      clearInterval(this.arpTimer);
      this.arpTimer = null;
    }
    const bpm = Math.max(40, Math.min(200, this.config.bpm));
    const eighthMs = (60 / bpm / 2) * 1000;
    const pattern = [0, 2, 4, 3, 5, 2, 4, 1];

    this.arpTimer = setInterval(() => {
      if (!this.ctx || !this.filter || !this.config.enabled) return;
      const now = this.ctx.currentTime;
      const deg = pattern[this.stepIdx % pattern.length];
      this.stepIdx += 1;
      const midi = scaleDegreeToMidi(deg, this.config.rootMidi, this.config.scaleId);

      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(midi), now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.16, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.18, eighthMs / 1000 * 1.4));

      osc.connect(env);
      env.connect(this.filter);
      osc.start(now);
      osc.stop(now + Math.max(0.22, eighthMs / 1000 * 1.6));
    }, eighthMs);
  }

  stop(): void {
    if (this.arpTimer !== null) {
      clearInterval(this.arpTimer);
      this.arpTimer = null;
    }
    for (const osc of this.padOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // already stopped
      }
    }
    this.padOscs = [];
    if (this.padGain) {
      try {
        this.padGain.disconnect();
      } catch {
        // ignore
      }
      this.padGain = null;
    }
  }

  dispose(): void {
    this.stop();
    if (this.filter) {
      this.filter.disconnect();
      this.filter = null;
    }
    if (this.outGain) {
      this.outGain.disconnect();
      this.outGain = null;
    }
  }
}
