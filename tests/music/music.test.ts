import { describe, expect, it } from 'vitest';
import {
  ALL_SCALE_IDS,
  AutotuneEngine,
  HoldClimbController,
  MusicalBrain,
  freqToMidi,
  getScaleNotesInRange,
  isNoteInScale,
  midiToFreq,
  midiToNoteName,
  quantizeMidiToScale,
  scaleDegreeToMidi,
} from '../../src/music';
import { DEFAULT_FACIAL_FRAME, DEFAULT_MUSICAL_SETTINGS } from '../../src/types/contracts';

describe('music/scales', () => {
  it('converts MIDI to frequency and back accurately', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(midiToFreq(57)).toBeCloseTo(220, 6);
    expect(freqToMidi(440)).toBeCloseTo(69, 6);
    expect(midiToNoteName(60)).toBe('C4');
    expect(midiToNoteName(57)).toBe('A3');
    expect(midiToNoteName(61)).toBe('C#4');
  });

  it('supports all 7 canonical scales', () => {
    expect(ALL_SCALE_IDS).toHaveLength(7);
    for (const scaleId of ALL_SCALE_IDS) {
      expect(isNoteInScale(57, 57, scaleId)).toBe(true);
      expect(scaleDegreeToMidi(0, 57, scaleId)).toBe(57);
      const notes = getScaleNotesInRange(48, 72, 57, scaleId);
      expect(notes.length).toBeGreaterThan(5);
      for (const n of notes) {
        expect(isNoteInScale(n, 57, scaleId)).toBe(true);
      }
    }
  });

  it('quantizes out-of-scale notes to nearest degree in scale', () => {
    // A minor pentatonic: A(57), C(60), D(62), E(64), G(67)
    expect(quantizeMidiToScale(58, 57, 'minor-pentatonic')).toBe(57);
    expect(quantizeMidiToScale(59, 57, 'minor-pentatonic')).toBe(60);
    expect(quantizeMidiToScale(63, 57, 'minor-pentatonic')).toBe(62);
  });
});

describe('music/autotuneEngine', () => {
  it('snaps instantly when retuneSpeedMs is 0', () => {
    const auto = new AutotuneEngine();
    auto.reset(57);
    const out = auto.update({
      rawMidi: 64,
      rootMidi: 57,
      scaleId: 'minor-pentatonic',
      retuneSpeedMs: 0,
      dtSec: 0.016,
    });
    expect(out.targetMidiNote).toBe(64);
    expect(out.currentMidiNote).toBe(64);
    expect(out.quantizedNoteName).toBe('E4');
  });

  it('glides smoothly when retuneSpeedMs > 0', () => {
    const auto = new AutotuneEngine();
    auto.reset(57);
    const step1 = auto.update({
      rawMidi: 69,
      rootMidi: 57,
      scaleId: 'minor-pentatonic',
      retuneSpeedMs: 120,
      dtSec: 0.016,
    });
    expect(step1.currentMidiNote).toBeGreaterThan(57);
    expect(step1.currentMidiNote).toBeLessThan(69);

    let last = step1;
    for (let i = 0; i < 30; i++) {
      last = auto.update({
        rawMidi: 69,
        rootMidi: 57,
        scaleId: 'minor-pentatonic',
        retuneSpeedMs: 120,
        dtSec: 0.016,
      });
    }
    expect(last.currentMidiNote).toBeCloseTo(69, 2);
  });
});

describe('music/holdClimbController', () => {
  it('climbs quantized scale degrees while held and decays on release', () => {
    const hc = new HoldClimbController();
    const start = hc.update({
      active: true,
      behavior: 'hold-climb',
      rootMidi: 57,
      scaleId: 'minor-pentatonic',
      climbRateStepsPerSec: 2,
      climbRangeSteps: 6,
      headPitchDeg: 0,
      dtSec: 0.01,
    });
    expect(start.degreeIndex).toBe(0);
    expect(start.targetMidiNote).toBe(57);

    let curr = start;
    for (let i = 0; i < 40; i++) {
      curr = hc.update({
        active: true,
        behavior: 'hold-climb',
        rootMidi: 57,
        scaleId: 'minor-pentatonic',
        climbRateStepsPerSec: 2,
        climbRangeSteps: 6,
        headPitchDeg: 0,
        dtSec: 0.05,
      });
    }
    expect(curr.climbProgress).toBeGreaterThan(0.6);
    expect(curr.targetMidiNote).toBeGreaterThan(57);
    expect(isNoteInScale(curr.targetMidiNote, 57, 'minor-pentatonic')).toBe(true);

    // Release and verify descent
    let released = curr;
    for (let i = 0; i < 50; i++) {
      released = hc.update({
        active: false,
        behavior: 'hold-climb',
        rootMidi: 57,
        scaleId: 'minor-pentatonic',
        climbRateStepsPerSec: 2,
        climbRangeSteps: 6,
        headPitchDeg: 0,
        dtSec: 0.05,
      });
    }
    expect(released.climbProgress).toBe(0);
    expect(released.degreeIndex).toBe(0);
  });

  it('tracks head pitch in head-theremin mode', () => {
    const hc = new HoldClimbController();
    let low = hc.update({
      active: true,
      behavior: 'head-theremin',
      rootMidi: 57,
      scaleId: 'major',
      climbRateStepsPerSec: 2,
      climbRangeSteps: 7,
      headPitchDeg: -15,
      dtSec: 0.1,
    });
    for (let i = 0; i < 10; i++) {
      low = hc.update({
        active: true,
        behavior: 'head-theremin',
        rootMidi: 57,
        scaleId: 'major',
        climbRateStepsPerSec: 2,
        climbRangeSteps: 7,
        headPitchDeg: -15,
        dtSec: 0.05,
      });
    }

    let high = low;
    for (let i = 0; i < 20; i++) {
      high = hc.update({
        active: true,
        behavior: 'head-theremin',
        rootMidi: 57,
        scaleId: 'major',
        climbRateStepsPerSec: 2,
        climbRangeSteps: 7,
        headPitchDeg: 20,
        dtSec: 0.05,
      });
    }
    expect(high.targetMidiNote).toBeGreaterThan(low.targetMidiNote);
  });
});

describe('music/musicalBrain', () => {
  it('supports hybrid-midi mode with keyboard pitch and facial vowel', () => {
    const brain = new MusicalBrain();
    brain.midi.noteOn(64, 0.9);
    const out = brain.step(
      {
        ...DEFAULT_FACIAL_FRAME,
        detected: true,
        isArticulating: true,
        confidence: 0.9,
        topVowel: 'O',
        vowels: { A: 0, E: 0, I: 0, O: 1, U: 0 },
      },
      { ...DEFAULT_MUSICAL_SETTINGS, mode: 'hybrid-midi', autotuneSpeedMs: 0 },
      0.016,
    );
    expect(out.active).toBe(true);
    expect(out.targetMidiNote).toBe(64);
    expect(out.quantizedNoteName).toBe('E4');
    expect(out.activeVowel).toBe('O');
    brain.midi.noteOff(64);
  });
});
