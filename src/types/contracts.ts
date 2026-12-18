export type VowelId = 'A' | 'E' | 'I' | 'O' | 'U';

export type VowelOrRest = VowelId | '---';

export type PerformanceMode = 'solo-gesture' | 'hybrid-midi';

export type SoloPitchBehavior = 'hold-climb' | 'head-theremin';

export type ScaleId =
  | 'minor-pentatonic'
  | 'natural-minor'
  | 'major'
  | 'dorian'
  | 'phrygian-cosmic'
  | 'harmonic-minor'
  | 'chromatic';

export interface HeadPose {
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
}

export interface FacialFrameState {
  timestampMs: number;
  detected: boolean;
  source: 'webcam' | 'simulator';
  vowels: Record<VowelId, number>;
  topVowel: VowelOrRest;
  confidence: number;
  isArticulating: boolean;
  kinematicNormS: number;
  channels6: [number, number, number, number, number, number];
  latent4d: [number, number, number, number];
  headPose: HeadPose;
  jawOpen: number;
  lipRoundness: number;
  smileWidth: number;
  eyebrowLift: number;
  calibrated: boolean;
  fps: number;
  landmarks2d?: Array<[number, number]>;
}

export interface TractVisualState {
  tongueIndex: number;
  tongueDiameter: number;
  lipDiameter: number;
  lipProtrusion: number;
  jawAngle: number;
  velum: number;
  tractProfile?: number[];
  glottisFreqHz: number;
  voicing: number;
  amplitudeRms: number;
  activeVowel: VowelOrRest;
  vowelWeights: Record<VowelId, number>;
  targetMidiNote: number;
  quantizedNoteName: string;
  climbProgress: number;
  waveform?: number[];
}

export interface MusicalSettings {
  mode: PerformanceMode;
  soloBehavior: SoloPitchBehavior;
  rootMidi: number;
  scaleId: ScaleId;
  autotuneSpeedMs: number;
  climbRateStepsPerSec: number;
  climbRangeSteps: number;
  vibratoDepthCents: number;
  voicePresetId: string;
  backingEnabled: boolean;
  backingBpm: number;
  backingVolume: number;
  masterVolume: number;
}

export interface VoicePresetOption {
  id: string;
  label: string;
  description?: string;
}

export interface MidiStatus {
  supported: boolean;
  connected: boolean;
  deviceNames: string[];
  lastNote?: number;
}

export const VOWEL_IDS: readonly VowelId[] = ['A', 'E', 'I', 'O', 'U'] as const;

export const VOWEL_COLORS: Record<VowelOrRest, string> = {
  A: '#FF3355',
  E: '#00D4FF',
  I: '#22FF88',
  O: '#B44CFF',
  U: '#FFB820',
  '---': '#66FCF1',
};

export const SCALE_LABELS: Record<ScaleId, string> = {
  'minor-pentatonic': 'Pentatonica Menor',
  'natural-minor': 'Menor Natural',
  major: 'Mayor',
  dorian: 'Dorica',
  'phrygian-cosmic': 'Frigia Cosmica',
  'harmonic-minor': 'Menor Armonica',
  chromatic: 'Cromatica',
};

export const DEFAULT_VOWEL_WEIGHTS: Record<VowelId, number> = {
  A: 0,
  E: 0,
  I: 0,
  O: 0,
  U: 0,
};

export const DEFAULT_FACIAL_FRAME: FacialFrameState = {
  timestampMs: 0,
  detected: false,
  source: 'simulator',
  vowels: { ...DEFAULT_VOWEL_WEIGHTS },
  topVowel: '---',
  confidence: 0,
  isArticulating: false,
  kinematicNormS: 0,
  channels6: [0, 0, 0, 0, 0, 0],
  latent4d: [0, 0, 0, 0],
  headPose: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 },
  jawOpen: 0,
  lipRoundness: 0,
  smileWidth: 0,
  eyebrowLift: 0,
  calibrated: true,
  fps: 60,
};

export const DEFAULT_TRACT_VISUAL: TractVisualState = {
  tongueIndex: 0.45,
  tongueDiameter: 0.65,
  lipDiameter: 0.35,
  lipProtrusion: 0.25,
  jawAngle: 0.15,
  velum: 0.05,
  glottisFreqHz: 220,
  voicing: 0,
  amplitudeRms: 0,
  activeVowel: '---',
  vowelWeights: { ...DEFAULT_VOWEL_WEIGHTS },
  targetMidiNote: 57,
  quantizedNoteName: 'A3',
  climbProgress: 0,
};

export const DEFAULT_MUSICAL_SETTINGS: MusicalSettings = {
  mode: 'solo-gesture',
  soloBehavior: 'hold-climb',
  rootMidi: 57, // A3
  scaleId: 'minor-pentatonic',
  autotuneSpeedMs: 35,
  climbRateStepsPerSec: 1.5,
  climbRangeSteps: 8,
  vibratoDepthCents: 35,
  voicePresetId: 'cyber-choir',
  backingEnabled: false,
  backingBpm: 96,
  backingVolume: 0.3,
  masterVolume: 0.78,
};
