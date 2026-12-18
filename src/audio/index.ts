export { ChimeraEngine } from './chimeraEngine';
export type {
  ChimeraEngineStatus,
  ChimeraTelemetrySnapshot,
  ChimeraControlFrame,
} from './chimeraEngine';

export {
  VOICE_PRESETS,
  VOICE_PRESET_OPTIONS,
  CHIMERA_VOWEL_TARGETS,
  NEUTRAL_ARTIC,
  getVoicePreset,
  blendVowelsToChimeraArtic,
  chimeraArticToVisualState,
} from './vowelToTract';
export type { ChimeraArticParams, VoicePresetConfig, VowelBlendInput } from './vowelToTract';

export { BackingSynth } from './backingSynth';
export type { BackingConfig } from './backingSynth';

export { AudioRecorder, encodeWavFromFloat32 } from './audioRecorder';
export { getChimeraWorkletSource } from './chimeraWorklet';
