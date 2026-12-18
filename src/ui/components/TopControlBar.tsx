import React from 'react';
import {
  MusicalSettings,
  PerformanceMode,
  SCALE_LABELS,
  ScaleId,
  VoicePresetOption,
} from '../../types/contracts';

export interface TopControlBarProps {
  settings: MusicalSettings;
  voicePresets: VoicePresetOption[];
  isRecording: boolean;
  isMuted: boolean;
  audioEngineLabel: string;
  onChangeMode: (mode: PerformanceMode) => void;
  onChangePreset: (presetId: string) => void;
  onChangeScale: (scaleId: ScaleId) => void;
  onChangeRoot: (rootMidi: number) => void;
  onToggleRecord: () => void;
  onToggleMute: () => void;
  onOpenArchitecture: () => void;
}

const ROOT_NOTE_OPTIONS: Array<{ midi: number; label: string }> = [
  { midi: 48, label: 'C3' },
  { midi: 49, label: 'C#3' },
  { midi: 50, label: 'D3' },
  { midi: 51, label: 'D#3' },
  { midi: 52, label: 'E3' },
  { midi: 53, label: 'F3' },
  { midi: 54, label: 'F#3' },
  { midi: 55, label: 'G3' },
  { midi: 56, label: 'G#3' },
  { midi: 57, label: 'A3' },
  { midi: 58, label: 'A#3' },
  { midi: 59, label: 'B3' },
  { midi: 60, label: 'C4' },
];

const SCALE_IDS: ScaleId[] = [
  'minor-pentatonic',
  'natural-minor',
  'major',
  'dorian',
  'phrygian-cosmic',
  'harmonic-minor',
  'chromatic',
];

export const TopControlBar: React.FC<TopControlBarProps> = ({
  settings,
  voicePresets,
  isRecording,
  isMuted,
  audioEngineLabel,
  onChangeMode,
  onChangePreset,
  onChangeScale,
  onChangeRoot,
  onToggleRecord,
  onToggleMute,
  onOpenArchitecture,
}) => {
  const faviconSrc = `${import.meta.env.BASE_URL}favicon.svg`;

  return (
    <header className="cfs-topbar">
      <div className="cfs-brand">
        <img src={faviconSrc} alt="Cosmic Face Singer" className="cfs-brand-mark" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <h1 className="cfs-brand-title">COSMIC FACE SINGER</h1>
          <span className="cfs-brand-sub">{audioEngineLabel}</span>
        </div>
      </div>

      <div className="cfs-topbar-group" style={{ flex: '0 1 auto' }}>
        <div className="cfs-segmented" role="group" aria-label="Modo de interpretacion">
          <button
            type="button"
            className={`cfs-seg-btn ${settings.mode === 'solo-gesture' ? 'is-active' : ''}`}
            onClick={() => onChangeMode('solo-gesture')}
            data-testid="mode-solo-gesture"
          >
            SOLO GESTOS: HOLD-CLIMB
          </button>
          <button
            type="button"
            className={`cfs-seg-btn ${settings.mode === 'hybrid-midi' ? 'is-active' : ''}`}
            onClick={() => onChangeMode('hybrid-midi')}
            data-testid="mode-hybrid-midi"
          >
            GESTOS + TECLADO/MIDI
          </button>
        </div>
      </div>

      <div className="cfs-topbar-group" style={{ flexShrink: 0 }}>
        <select
          className="cfs-select"
          aria-label="Voz o criatura Chimera"
          value={settings.voicePresetId}
          onChange={(e) => onChangePreset(e.target.value)}
          title="Preset de voz fisica Chimera"
        >
          {voicePresets.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
        </select>

        <select
          className="cfs-select"
          aria-label="Nota raiz"
          value={settings.rootMidi}
          onChange={(e) => onChangeRoot(Number(e.target.value))}
          title="Nota tonica"
          style={{ width: 58 }}
        >
          {ROOT_NOTE_OPTIONS.map((opt) => (
            <option key={opt.midi} value={opt.midi}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          className="cfs-select"
          aria-label="Escala musical"
          value={settings.scaleId}
          onChange={(e) => onChangeScale(e.target.value as ScaleId)}
          title="Escala de cuantizacion"
          style={{ maxWidth: 142 }}
        >
          {SCALE_IDS.map((id) => (
            <option key={id} value={id}>
              {SCALE_LABELS[id]}
            </option>
          ))}
        </select>

        <button
          type="button"
          className={`cfs-btn cfs-btn-sm ${isRecording ? 'cfs-btn-danger is-active' : ''}`}
          onClick={onToggleRecord}
          title={isRecording ? 'Detener y descargar grabacion WAV' : 'Grabar audio maestro en WAV'}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: isRecording ? '#ffffff' : 'var(--cfs-danger)',
              display: 'inline-block',
            }}
          />
          {isRecording ? 'REC...' : 'WAV'}
        </button>

        <button
          type="button"
          className={`cfs-btn cfs-btn-sm ${isMuted ? 'cfs-btn-danger is-active' : ''}`}
          onClick={onToggleMute}
          title={isMuted ? 'Reactivar audio maestro' : 'Silenciar audio de emergencia'}
        >
          {isMuted ? 'MUTEADO' : 'MUTE'}
        </button>

        <button
          type="button"
          className="cfs-btn cfs-btn-sm"
          onClick={onOpenArchitecture}
          title="Ver arquitectura del sistema y licencias"
        >
          ARQUITECTURA
        </button>
      </div>
    </header>
  );
};
