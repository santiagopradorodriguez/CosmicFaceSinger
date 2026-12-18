export {
  SCALE_INTERVALS,
  NOTE_NAMES,
  ALL_SCALE_IDS,
  midiToFreq,
  freqToMidi,
  midiToNoteName,
  isNoteInScale,
  quantizeMidiToScale,
  scaleDegreeToMidi,
  getScaleNotesInRange,
} from './scales';

export { AutotuneEngine } from './autotuneEngine';
export type { AutotuneOutput } from './autotuneEngine';

export { HoldClimbController } from './holdClimbController';
export type { HoldClimbOutput, HoldClimbParams } from './holdClimbController';

export { MidiController } from './midiController';
export type { MidiNoteCallback, MidiStatusCallback } from './midiController';

export { MusicalBrain } from './musicalBrain';
export type { MusicalBrainOutput } from './musicalBrain';
