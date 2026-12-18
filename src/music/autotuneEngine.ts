import type { ScaleId } from '../types/contracts';
import { midiToFreq, midiToNoteName, quantizeMidiToScale } from './scales';

export interface AutotuneOutput {
  targetMidiNote: number;
  currentMidiNote: number;
  glottisFreqHz: number;
  quantizedNoteName: string;
  detuneCents: number;
}

export class AutotuneEngine {
  private currentMidi = 57;
  private initialized = false;
  private vibratoPhase = 0;

  reset(initialMidi = 57): void {
    this.currentMidi = initialMidi;
    this.initialized = true;
    this.vibratoPhase = 0;
  }

  update(params: {
    rawMidi: number;
    rootMidi: number;
    scaleId: ScaleId;
    retuneSpeedMs: number;
    dtSec: number;
    vibratoDepthCents?: number;
    vibratoRateHz?: number;
    bypassQuantize?: boolean;
  }): AutotuneOutput {
    const {
      rawMidi,
      rootMidi,
      scaleId,
      retuneSpeedMs,
      dtSec,
      vibratoDepthCents = 0,
      vibratoRateHz = 5.4,
      bypassQuantize = false,
    } = params;

    const targetMidiNote = bypassQuantize
      ? Math.round(rawMidi)
      : quantizeMidiToScale(rawMidi, rootMidi, scaleId);

    const safeDt = Math.max(0, Math.min(0.25, dtSec));

    if (!this.initialized) {
      this.currentMidi = targetMidiNote;
      this.initialized = true;
    } else if (retuneSpeedMs <= 0.5) {
      this.currentMidi = targetMidiNote;
    } else {
      const tauSec = Math.max(0.001, retuneSpeedMs / 1000 / 2.2);
      const alpha = 1 - Math.exp(-safeDt / tauSec);
      this.currentMidi += (targetMidiNote - this.currentMidi) * alpha;
      if (Math.abs(targetMidiNote - this.currentMidi) < 1e-4) {
        this.currentMidi = targetMidiNote;
      }
    }

    this.vibratoPhase = (this.vibratoPhase + safeDt * vibratoRateHz * Math.PI * 2) % (Math.PI * 2);
    const detuneCents = vibratoDepthCents * Math.sin(this.vibratoPhase);
    const effectiveMidi = this.currentMidi + detuneCents / 100;

    return {
      targetMidiNote,
      currentMidiNote: this.currentMidi,
      glottisFreqHz: midiToFreq(effectiveMidi),
      quantizedNoteName: midiToNoteName(targetMidiNote),
      detuneCents,
    };
  }
}
