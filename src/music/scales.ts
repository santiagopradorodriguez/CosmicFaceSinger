import type { ScaleId } from '../types/contracts';

export const SCALE_INTERVALS: Record<ScaleId, readonly number[]> = {
  'minor-pentatonic': [0, 3, 5, 7, 10],
  'natural-minor': [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  'phrygian-cosmic': [0, 1, 4, 5, 7, 8, 10],
  'harmonic-minor': [0, 2, 3, 5, 7, 8, 11],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

export const NOTE_NAMES: readonly string[] = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
];

export const ALL_SCALE_IDS: readonly ScaleId[] = [
  'minor-pentatonic',
  'natural-minor',
  'major',
  'dorian',
  'phrygian-cosmic',
  'harmonic-minor',
  'chromatic',
];

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freqHz: number): number {
  if (freqHz <= 0) return 0;
  return 69 + 12 * Math.log2(freqHz / 440);
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES[pc]}${octave}`;
}

export function isNoteInScale(midi: number, rootMidi: number, scaleId: ScaleId): boolean {
  const intervals = SCALE_INTERVALS[scaleId];
  const rel = ((Math.round(midi) - Math.round(rootMidi)) % 12 + 12) % 12;
  return intervals.includes(rel);
}

export function quantizeMidiToScale(midi: number, rootMidi: number, scaleId: ScaleId): number {
  const intervals = SCALE_INTERVALS[scaleId];
  const root = Math.round(rootMidi);
  const base = Math.floor((midi - root) / 12);
  let bestMidi = root + base * 12;
  let bestDist = Infinity;

  for (let oct = base - 1; oct <= base + 1; oct++) {
    for (let i = 0; i < intervals.length; i++) {
      const candidate = root + oct * 12 + intervals[i];
      const dist = Math.abs(candidate - midi);
      if (dist < bestDist) {
        bestDist = dist;
        bestMidi = candidate;
      }
    }
  }
  return bestMidi;
}

export function scaleDegreeToMidi(degree: number, rootMidi: number, scaleId: ScaleId): number {
  const intervals = SCALE_INTERVALS[scaleId];
  const len = intervals.length;
  const d = Math.round(degree);
  const oct = Math.floor(d / len);
  const idx = ((d % len) + len) % len;
  return Math.round(rootMidi) + oct * 12 + intervals[idx];
}

export function getScaleNotesInRange(
  minMidi: number,
  maxMidi: number,
  rootMidi: number,
  scaleId: ScaleId,
): number[] {
  const out: number[] = [];
  for (let m = Math.ceil(minMidi); m <= Math.floor(maxMidi); m++) {
    if (isNoteInScale(m, rootMidi, scaleId)) {
      out.push(m);
    }
  }
  return out;
}
