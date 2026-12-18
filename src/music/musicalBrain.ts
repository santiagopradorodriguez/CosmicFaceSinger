import type { FacialFrameState, MusicalSettings, VowelOrRest } from '../types/contracts';
import { AutotuneEngine } from './autotuneEngine';
import { HoldClimbController } from './holdClimbController';
import { MidiController } from './midiController';

export interface MusicalBrainOutput {
  active: boolean;
  gate: number;
  voicing: number;
  targetMidiNote: number;
  currentMidiNote: number;
  glottisFreqHz: number;
  quantizedNoteName: string;
  climbProgress: number;
  vibratoDepthCents: number;
  activeVowel: VowelOrRest;
  velocity: number;
}

/**
 * Coordinates facial gesture input, Mode 1 (hybrid-midi), Mode 2 (solo-gesture),
 * Hold-to-Climb / Head-Theremin, eyebrow vibrato, and Autotune quantization.
 */
export class MusicalBrain {
  readonly autotune = new AutotuneEngine();
  readonly holdClimb = new HoldClimbController();
  readonly midi = new MidiController();

  private lastVowel: VowelOrRest = 'A';
  private gateSmoothed = 0;

  reset(rootMidi = 57): void {
    this.autotune.reset(rootMidi);
    this.holdClimb.reset();
    this.midi.allNotesOff();
    this.gateSmoothed = 0;
  }

  step(
    frame: FacialFrameState,
    settings: MusicalSettings,
    dtSec: number,
    manualVowelOverride: VowelOrRest | null = null,
    forceGate = false,
  ): MusicalBrainOutput {
    const safeDt = Math.max(0, Math.min(0.25, dtSec));
    const heldNote = this.midi.getActiveNote();

    // Determine active vowel
    let activeVowel: VowelOrRest = manualVowelOverride ?? frame.topVowel;
    if (activeVowel !== '---') {
      this.lastVowel = activeVowel;
    }

    const gestureActive =
      forceGate ||
      (manualVowelOverride !== null && manualVowelOverride !== '---') ||
      (frame.detected && frame.isArticulating && frame.confidence >= 0.25);

    let active = false;
    let rawMidi = settings.rootMidi;
    let climbProgress = 0;
    let velocity = 0.85;
    let bypassQuantize = false;

    if (settings.mode === 'hybrid-midi') {
      // Mode 1: pitch comes from keyboard / Web MIDI; vowels come from face/manual override
      if (heldNote) {
        active = true;
        rawMidi = heldNote.midi;
        velocity = heldNote.velocity;
        bypassQuantize = true; // Respect played MIDI key directly
        if (activeVowel === '---') {
          activeVowel = this.lastVowel;
        }
      } else {
        active = false;
        rawMidi = settings.rootMidi;
      }
      // Keep hold-climb reset in hybrid mode
      this.holdClimb.update({
        active: false,
        behavior: settings.soloBehavior,
        rootMidi: settings.rootMidi,
        scaleId: settings.scaleId,
        climbRateStepsPerSec: settings.climbRateStepsPerSec,
        climbRangeSteps: settings.climbRangeSteps,
        headPitchDeg: frame.headPose.pitchDeg,
        dtSec: safeDt,
      });
    } else {
      // Mode 2: solo-gesture (hold-climb or head-theremin)
      // If a MIDI key is pressed even in solo mode, allow it to act as root override
      const anchorRoot = heldNote ? heldNote.midi : settings.rootMidi;
      active = gestureActive || heldNote !== null;
      velocity = heldNote ? heldNote.velocity : Math.max(0.45, Math.min(1, 0.55 + frame.confidence * 0.45));

      const hc = this.holdClimb.update({
        active,
        behavior: settings.soloBehavior,
        rootMidi: anchorRoot,
        scaleId: settings.scaleId,
        climbRateStepsPerSec: settings.climbRateStepsPerSec,
        climbRangeSteps: settings.climbRangeSteps,
        headPitchDeg: frame.headPose.pitchDeg,
        dtSec: safeDt,
      });

      rawMidi = hc.targetMidiNote;
      climbProgress = hc.climbProgress;
      if (active && activeVowel === '---') {
        activeVowel = this.lastVowel;
      }
    }

    // Eyebrow lift drives expressive vibrato
    const eyebrowFactor = Math.max(0, Math.min(1, frame.eyebrowLift));
    const vibratoDepthCents =
      settings.vibratoDepthCents * (0.25 + 0.75 * eyebrowFactor);

    const auto = this.autotune.update({
      rawMidi,
      rootMidi: settings.rootMidi,
      scaleId: settings.scaleId,
      retuneSpeedMs: settings.autotuneSpeedMs,
      dtSec: safeDt,
      vibratoDepthCents: active ? vibratoDepthCents : 0,
      vibratoRateHz: 5.2 + eyebrowFactor * 1.4,
      bypassQuantize,
    });

    // Smooth gate envelope (snappy attack, gentle release)
    const targetGate = active ? velocity : 0;
    const tau = active ? 0.018 : 0.065;
    const alpha = 1 - Math.exp(-safeDt / tau);
    this.gateSmoothed += (targetGate - this.gateSmoothed) * alpha;
    if (this.gateSmoothed < 0.002 && !active) {
      this.gateSmoothed = 0;
    }

    return {
      active,
      gate: this.gateSmoothed,
      voicing: active ? 1 : 0,
      targetMidiNote: auto.targetMidiNote,
      currentMidiNote: auto.currentMidiNote,
      glottisFreqHz: auto.glottisFreqHz,
      quantizedNoteName: auto.quantizedNoteName,
      climbProgress,
      vibratoDepthCents,
      activeVowel: active ? activeVowel : '---',
      velocity,
    };
  }
}
