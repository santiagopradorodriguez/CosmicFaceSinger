import type {
  TractVisualState,
  VoicePresetOption,
  VowelId,
  VowelOrRest,
} from '../types/contracts';
import { VOWEL_IDS } from '../types/contracts';

/**
 * Subset of CHIMERA HumanArtic parameters used for continuous vowel synthesis.
 * Values calibrated directly from chimera-vocal-synth vowelTargets.generated.json.
 */
export interface ChimeraArticParams {
  jaw: number;
  tbX: number;
  tbY: number;
  ttX: number;
  ttY: number;
  ttCurl: number;
  root: number;
  lipAp: number;
  lipProt: number;
  lipWidth: number;
  labiodental: number;
  velum: number;
  larynx: number;
  epilarynx: number;
  ventricular: number;
  lateral: number;
  dorsum: number;
}

export interface VoicePresetConfig extends VoicePresetOption {
  kind: 'human' | 'creature';
  creatureId?: 'songbird' | 'seal' | 'alligator' | 'elephant';
  body?: { female: number; child: number };
  breathiness: number;
  tension: number;
  brightness: number;
  roughness: number;
  pitchOffsetSemitones: number;
  reverbMix: number;
}

export const VOICE_PRESETS: readonly VoicePresetConfig[] = [
  {
    id: 'cyber-choir',
    label: 'Cyber Choir',
    description: 'Voz humana eterea con mezcla de coro cosmico',
    kind: 'human',
    body: { female: 0.65, child: 0.0 },
    breathiness: 0.22,
    tension: 0.45,
    brightness: 0.62,
    roughness: 0.04,
    pitchOffsetSemitones: 0,
    reverbMix: 0.36,
  },
  {
    id: 'soprano',
    label: 'Soprano',
    description: 'Tracto vocal femenino brillante',
    kind: 'human',
    body: { female: 1.0, child: 0.0 },
    breathiness: 0.14,
    tension: 0.55,
    brightness: 0.72,
    roughness: 0.02,
    pitchOffsetSemitones: 12,
    reverbMix: 0.28,
  },
  {
    id: 'tenor',
    label: 'Tenor',
    description: 'Tracto vocal masculino equilibrado',
    kind: 'human',
    body: { female: 0.15, child: 0.0 },
    breathiness: 0.12,
    tension: 0.52,
    brightness: 0.55,
    roughness: 0.03,
    pitchOffsetSemitones: 0,
    reverbMix: 0.24,
  },
  {
    id: 'bass',
    label: 'Bass',
    description: 'Tracto vocal profundo de registro grave',
    kind: 'human',
    body: { female: 0.0, child: 0.0 },
    breathiness: 0.1,
    tension: 0.62,
    brightness: 0.38,
    roughness: 0.06,
    pitchOffsetSemitones: -12,
    reverbMix: 0.26,
  },
  {
    id: 'child-synth',
    label: 'Child Synth',
    description: 'Tracto vocal corto y cristalino',
    kind: 'human',
    body: { female: 0.45, child: 0.92 },
    breathiness: 0.18,
    tension: 0.42,
    brightness: 0.78,
    roughness: 0.0,
    pitchOffsetSemitones: 12,
    reverbMix: 0.3,
  },
  {
    id: 'creature-songbird',
    label: 'Songbird',
    description: 'Criatura Chimera: siringe de ave cantora',
    kind: 'creature',
    creatureId: 'songbird',
    breathiness: 0.08,
    tension: 0.6,
    brightness: 0.85,
    roughness: 0.02,
    pitchOffsetSemitones: 12,
    reverbMix: 0.38,
  },
  {
    id: 'creature-seal',
    label: 'Cosmic Seal',
    description: 'Criatura Chimera: tracto vocal de foca',
    kind: 'creature',
    creatureId: 'seal',
    breathiness: 0.15,
    tension: 0.5,
    brightness: 0.5,
    roughness: 0.08,
    pitchOffsetSemitones: 0,
    reverbMix: 0.32,
  },
  {
    id: 'creature-alligator',
    label: 'Alligator Bass',
    description: 'Criatura Chimera: resonador grave de caiman',
    kind: 'creature',
    creatureId: 'alligator',
    breathiness: 0.12,
    tension: 0.7,
    brightness: 0.3,
    roughness: 0.18,
    pitchOffsetSemitones: -12,
    reverbMix: 0.34,
  },
  {
    id: 'creature-elephant',
    label: 'Nebula Elephant',
    description: 'Criatura Chimera: trompa resonante gigante',
    kind: 'creature',
    creatureId: 'elephant',
    breathiness: 0.18,
    tension: 0.58,
    brightness: 0.45,
    roughness: 0.12,
    pitchOffsetSemitones: -12,
    reverbMix: 0.4,
  },
];

export const VOICE_PRESET_OPTIONS: VoicePresetOption[] = VOICE_PRESETS.map(
  ({ id, label, description }) => ({ id, label, description }),
);

export function getVoicePreset(id: string): VoicePresetConfig {
  return VOICE_PRESETS.find((p) => p.id === id) ?? VOICE_PRESETS[0];
}

/**
 * Calibrated articulatory vowel targets from Chimera's physical vocal tract model.
 */
export const CHIMERA_VOWEL_TARGETS: Record<VowelId, ChimeraArticParams> = {
  A: {
    jaw: 1.649,
    tbX: 2.292,
    tbY: 5.667,
    ttX: 5.617,
    ttY: 5.487,
    ttCurl: 0,
    root: -0.373,
    lipAp: 2.0,
    lipProt: 0,
    lipWidth: 1.0,
    labiodental: 0,
    velum: 0.05,
    larynx: 0.37,
    epilarynx: 0.25,
    ventricular: 0,
    lateral: 0,
    dorsum: 0,
  },
  E: {
    jaw: 0.745,
    tbX: 3.6,
    tbY: 7.236,
    ttX: 6.396,
    ttY: 6.817,
    ttCurl: 0,
    root: 0.269,
    lipAp: 1.315,
    lipProt: 0,
    lipWidth: 1.0,
    labiodental: 0,
    velum: 0.04,
    larynx: 0.506,
    epilarynx: 0.3,
    ventricular: 0,
    lateral: 0,
    dorsum: 0,
  },
  I: {
    jaw: 0.413,
    tbX: 3.683,
    tbY: 7.739,
    ttX: 6.545,
    ttY: 7.288,
    ttCurl: 0,
    root: 0.514,
    lipAp: 1.046,
    lipProt: 0,
    lipWidth: 1.0,
    labiodental: 0,
    velum: 0.03,
    larynx: 0.798,
    epilarynx: 0.32,
    ventricular: 0,
    lateral: 0,
    dorsum: 0,
  },
  O: {
    jaw: 0.668,
    tbX: 1.519,
    tbY: 6.592,
    ttX: 5.801,
    ttY: 6.66,
    ttCurl: 0,
    root: 0.227,
    lipAp: 0.405,
    lipProt: 0.597,
    lipWidth: 0.027,
    labiodental: 0,
    velum: 0.06,
    larynx: 0.061,
    epilarynx: 0.22,
    ventricular: 0,
    lateral: 0,
    dorsum: 0,
  },
  U: {
    jaw: 0.203,
    tbX: 2.419,
    tbY: 7.428,
    ttX: 6.239,
    ttY: 7.369,
    ttCurl: 0,
    root: 0.402,
    lipAp: 0.291,
    lipProt: 1.4,
    lipWidth: 0.065,
    labiodental: 0,
    velum: 0.04,
    larynx: 0.252,
    epilarynx: 0.2,
    ventricular: 0,
    lateral: 0,
    dorsum: 0,
  },
};

export const NEUTRAL_ARTIC: ChimeraArticParams = {
  jaw: 0.55,
  tbX: 2.6,
  tbY: 6.6,
  ttX: 6.0,
  ttY: 6.4,
  ttCurl: 0,
  root: 0.1,
  lipAp: 0.9,
  lipProt: 0.2,
  lipWidth: 0.6,
  labiodental: 0,
  velum: 0.05,
  larynx: 0.35,
  epilarynx: 0.25,
  ventricular: 0,
  lateral: 0,
  dorsum: 0,
};

const ARTIC_KEYS: readonly (keyof ChimeraArticParams)[] = [
  'jaw',
  'tbX',
  'tbY',
  'ttX',
  'ttY',
  'ttCurl',
  'root',
  'lipAp',
  'lipProt',
  'lipWidth',
  'labiodental',
  'velum',
  'larynx',
  'epilarynx',
  'ventricular',
  'lateral',
  'dorsum',
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface VowelBlendInput {
  vowelWeights: Record<VowelId, number>;
  activeVowel?: VowelOrRest;
  jawOpen?: number;
  lipRoundness?: number;
  smileWidth?: number;
  manualOverride?: {
    tongueIndex: number;
    tongueDiameter: number;
    lipDiameter: number;
  } | null;
}

/**
 * Smoothly blends Chimera vocal tract articulators from vowel probabilities
 * plus continuous facial cues (jawOpen, lipRoundness, smileWidth).
 */
export function blendVowelsToChimeraArtic(input: VowelBlendInput): ChimeraArticParams {
  const { vowelWeights, jawOpen, lipRoundness, smileWidth, manualOverride } = input;

  let total = 0;
  for (const v of VOWEL_IDS) {
    total += Math.max(0, vowelWeights[v] ?? 0);
  }

  const out: ChimeraArticParams = { ...NEUTRAL_ARTIC };

  if (total > 1e-4) {
    for (const k of ARTIC_KEYS) {
      let acc = 0;
      for (const v of VOWEL_IDS) {
        const w = Math.max(0, vowelWeights[v] ?? 0) / total;
        acc += CHIMERA_VOWEL_TARGETS[v][k] * w;
      }
      out[k] = acc;
    }
  } else if (input.activeVowel && input.activeVowel !== '---') {
    Object.assign(out, CHIMERA_VOWEL_TARGETS[input.activeVowel]);
  }

  // Subtle continuous facial expression nudges
  if (typeof jawOpen === 'number' && Number.isFinite(jawOpen)) {
    const j = clamp(jawOpen, 0, 1);
    out.jaw = clamp(out.jaw * 0.72 + (0.2 + j * 1.65) * 0.28, 0.1, 2.1);
  }
  if (typeof lipRoundness === 'number' && Number.isFinite(lipRoundness)) {
    const r = clamp(lipRoundness, 0, 1);
    out.lipProt = clamp(out.lipProt + (r - 0.3) * 0.5, 0, 1.6);
    out.lipWidth = clamp(out.lipWidth - r * 0.35, 0, 1);
  }
  if (typeof smileWidth === 'number' && Number.isFinite(smileWidth)) {
    const s = clamp(smileWidth, 0, 1);
    out.lipWidth = clamp(out.lipWidth + s * 0.25, 0, 1);
  }

  // Direct manipulation override from CosmicPuppetCanvas drag
  if (manualOverride) {
    const ti = clamp(manualOverride.tongueIndex, 0, 1);
    const td = clamp(manualOverride.tongueDiameter, 0, 1);
    const ld = clamp(manualOverride.lipDiameter, 0, 1);
    out.tbX = 1.4 + ti * 2.5;
    out.tbY = 5.4 + (1 - td) * 2.5;
    out.ttX = 5.4 + ti * 1.3;
    out.ttY = 5.3 + (1 - td) * 2.2;
    out.lipAp = 0.2 + ld * 1.9;
    out.jaw = 0.2 + ld * 1.5;
  }

  return out;
}

/**
 * Converts Chimera physical articulators into normalized TractVisualState for CosmicPuppetCanvas.
 */
export function chimeraArticToVisualState(
  artic: ChimeraArticParams,
  meta: {
    glottisFreqHz: number;
    voicing: number;
    amplitudeRms: number;
    activeVowel: VowelOrRest;
    vowelWeights: Record<VowelId, number>;
    targetMidiNote: number;
    quantizedNoteName: string;
    climbProgress: number;
    tractProfile?: number[];
    waveform?: number[];
  },
): TractVisualState {
  // Map Chimera physical ranges (cm / normalized) into [0..1] visual coordinates
  const tongueIndex = clamp((artic.tbX - 1.4) / 2.5, 0, 1);
  const tongueDiameter = clamp(1 - (artic.tbY - 5.4) / 2.5, 0, 1);
  const lipDiameter = clamp((artic.lipAp - 0.2) / 1.9, 0, 1);
  const lipProtrusion = clamp(artic.lipProt / 1.4, 0, 1);
  const jawAngle = clamp((artic.jaw - 0.15) / 1.65, 0, 1);
  const velum = clamp(artic.velum, 0, 1);

  return {
    tongueIndex,
    tongueDiameter,
    lipDiameter,
    lipProtrusion,
    jawAngle,
    velum,
    tractProfile: meta.tractProfile,
    glottisFreqHz: meta.glottisFreqHz,
    voicing: meta.voicing,
    amplitudeRms: meta.amplitudeRms,
    activeVowel: meta.activeVowel,
    vowelWeights: { ...meta.vowelWeights },
    targetMidiNote: meta.targetMidiNote,
    quantizedNoteName: meta.quantizedNoteName,
    climbProgress: meta.climbProgress,
    waveform: meta.waveform,
  };
}
