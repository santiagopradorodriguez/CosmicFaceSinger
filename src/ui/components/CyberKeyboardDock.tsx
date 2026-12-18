import React, { useMemo } from 'react';
import {
  MidiStatus,
  SCALE_LABELS,
  ScaleId,
  VOWEL_IDS,
  VowelId,
  VowelOrRest,
} from '../../types/contracts';

export interface CyberKeyboardDockProps {
  rootMidi: number;
  scaleId: ScaleId;
  activeNoteMidi: number | null;
  heldNotes: number[];
  activeVowel: VowelOrRest;
  midiStatus: MidiStatus;
  onNoteDown: (midi: number) => void;
  onNoteUp: (midi: number) => void;
  onQuickVowelDown: (vowel: VowelId) => void;
  onQuickVowelUp: () => void;
}

const SCALE_INTERVALS: Record<ScaleId, number[]> = {
  'minor-pentatonic': [0, 3, 5, 7, 10],
  'natural-minor': [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  'phrygian-cosmic': [0, 1, 4, 5, 7, 8, 11],
  'harmonic-minor': [0, 2, 3, 5, 7, 8, 11],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

// QWERTY binding labels shown on keys (2 octaves starting at C3 = 48)
const QWERTY_LABELS: Record<number, string> = {
  48: 'Z',
  49: 'S',
  50: 'X',
  51: 'D',
  52: 'C',
  53: 'V',
  54: 'G',
  55: 'B',
  56: 'H',
  57: 'N',
  58: 'J',
  59: 'M',
  60: 'Q',
  61: '2',
  62: 'W',
  63: '3',
  64: 'E',
  65: 'R',
  66: '5',
  67: 'T',
  68: '6',
  69: 'Y',
  70: '7',
  71: 'U',
  72: 'I',
};

const START_MIDI = 48; // C3
const END_MIDI = 72; // C5 (2 octaves + top C)

export const CyberKeyboardDock: React.FC<CyberKeyboardDockProps> = ({
  rootMidi,
  scaleId,
  activeNoteMidi,
  heldNotes,
  activeVowel,
  midiStatus,
  onNoteDown,
  onNoteUp,
  onQuickVowelDown,
  onQuickVowelUp,
}) => {
  const inScaleSet = useMemo(() => {
    const intervals = SCALE_INTERVALS[scaleId] ?? SCALE_INTERVALS['minor-pentatonic'];
    const rootPc = ((rootMidi % 12) + 12) % 12;
    return new Set(intervals.map((i) => (rootPc + i) % 12));
  }, [rootMidi, scaleId]);

  const { whiteKeys, blackKeys } = useMemo(() => {
    const whites: Array<{ midi: number; label: string; qwerty: string; inScale: boolean }> = [];
    const blacks: Array<{
      midi: number;
      label: string;
      qwerty: string;
      inScale: boolean;
      leftWhiteIndex: number;
    }> = [];

    for (let m = START_MIDI; m <= END_MIDI; m++) {
      const pc = m % 12;
      const octave = Math.floor(m / 12) - 1;
      const label = `${NOTE_NAMES[pc]}${octave}`;
      const qwerty = QWERTY_LABELS[m] ?? '';
      const inScale = inScaleSet.has(pc);

      if (BLACK_PITCH_CLASSES.has(pc)) {
        blacks.push({
          midi: m,
          label,
          qwerty,
          inScale,
          leftWhiteIndex: whites.length - 1,
        });
      } else {
        whites.push({ midi: m, label, qwerty, inScale });
      }
    }
    return { whiteKeys: whites, blackKeys: blacks };
  }, [inScaleSet]);

  const whiteWidthPct = 100 / whiteKeys.length;
  const blackWidthPct = whiteWidthPct * 0.64;

  const isNoteActive = (midi: number) => activeNoteMidi === midi || heldNotes.includes(midi);

  return (
    <footer className="cfs-dock" aria-label="Teclado MIDI y pads de vocales">
      <div className="cfs-dock-head">
        <div className="cfs-row" style={{ gap: 8 }}>
          <span className="cfs-panel-title">TECLADO COSMICO (2 OCTAVAS)</span>
          <span className="cfs-badge cfs-badge-accent">{SCALE_LABELS[scaleId]}</span>
          <span
            className={`cfs-badge ${midiStatus.connected ? 'cfs-badge-ok' : ''}`}
            title={
              midiStatus.connected
                ? `MIDI: ${midiStatus.deviceNames.join(', ')}`
                : midiStatus.supported
                  ? 'Sin dispositivo MIDI conectado (usa QWERTY Z..M / Q..I)'
                  : 'Web MIDI no soportado en este navegador'
            }
          >
            {midiStatus.connected
              ? `MIDI: ${midiStatus.deviceNames[0] || 'CONECTADO'}`
              : 'MIDI: STANDBY'}
          </span>
          <span className="cfs-mono" style={{ fontSize: '0.6rem', color: 'var(--cfs-text-muted)' }}>
            QWERTY: Z..M / Q..I
          </span>
        </div>

        <div className="cfs-row" style={{ gap: 6 }}>
          <span className="cfs-label" style={{ fontSize: '0.58rem' }}>
            Vocal Rapida:
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            {VOWEL_IDS.map((v) => (
              <button
                key={v}
                type="button"
                className={`cfs-vowel-pad ${activeVowel === v ? 'is-active' : ''}`}
                data-vowel={v}
                style={{ width: 28, padding: '2px 0', fontSize: '0.68rem' }}
                onPointerDown={() => onQuickVowelDown(v)}
                onPointerUp={onQuickVowelUp}
                onPointerLeave={onQuickVowelUp}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="cfs-keyboard" role="group" aria-label="Piano interactivo">
        {whiteKeys.map((k) => {
          const active = isNoteActive(k.midi);
          return (
            <button
              key={k.midi}
              type="button"
              className={`cfs-key-white ${k.inScale ? 'is-in-scale' : ''} ${active ? 'is-active' : ''}`}
              style={{ borderTop: 'none', borderBottom: 'none', borderLeft: 'none', paddingLeft: 0, paddingRight: 0 }}
              onPointerDown={() => onNoteDown(k.midi)}
              onPointerUp={() => onNoteUp(k.midi)}
              onPointerLeave={() => {
                if (heldNotes.includes(k.midi)) onNoteUp(k.midi);
              }}
              aria-label={k.label}
            >
              {k.qwerty && (
                <span style={{ fontSize: '0.52rem', opacity: 0.72, marginBottom: 1 }}>
                  {k.qwerty}
                </span>
              )}
              <span>{k.label}</span>
            </button>
          );
        })}

        {blackKeys.map((k) => {
          const active = isNoteActive(k.midi);
          const leftPct = (k.leftWhiteIndex + 1) * whiteWidthPct - blackWidthPct / 2;
          return (
            <button
              key={k.midi}
              type="button"
              className={`cfs-key-black ${k.inScale ? 'is-in-scale' : ''} ${active ? 'is-active' : ''}`}
              style={{
                left: `${leftPct}%`,
                width: `${blackWidthPct}%`,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onNoteDown(k.midi);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                onNoteUp(k.midi);
              }}
              onPointerLeave={() => {
                if (heldNotes.includes(k.midi)) onNoteUp(k.midi);
              }}
              aria-label={k.label}
            >
              {k.qwerty}
            </button>
          );
        })}
      </div>
    </footer>
  );
};
