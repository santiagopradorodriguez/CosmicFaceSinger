import React from 'react';

export interface LaunchOverlayProps {
  onStartCamera: () => void;
  onStartDemo: () => void;
  isStarting?: boolean;
  errorMessage?: string | null;
}

export const LaunchOverlay: React.FC<LaunchOverlayProps> = ({
  onStartCamera,
  onStartDemo,
  isStarting = false,
  errorMessage = null,
}) => {
  const faviconSrc = `${import.meta.env.BASE_URL}favicon.svg`;

  return (
    <div className="cfs-overlay" role="dialog" aria-modal="true" aria-labelledby="cfs-launch-heading">
      <div className="cfs-launch-card">
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 4 }}>
          <img
            src={faviconSrc}
            alt="Cosmic Face Singer"
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              boxShadow: '0 0 28px rgba(102, 252, 241, 0.38)',
            }}
          />
        </div>

        <div className="cfs-stack" style={{ gap: 6 }}>
          <div className="cfs-badge cfs-badge-accent" style={{ alignSelf: 'center' }}>
            NANDU 4D // CHIMERA VOCAL SYNTH WASM
          </div>
          <h1 id="cfs-launch-heading" className="cfs-launch-title">
            COSMIC FACE SINGER
          </h1>
          <p
            style={{
              margin: '4px auto 0',
              maxWidth: 500,
              fontSize: '0.88rem',
              lineHeight: 1.5,
              color: 'var(--cfs-text-secondary)',
            }}
          >
            Instrumento vocal facial en tiempo real. Decodifica vocales desde 6 canales cinematicos
            mediante GeoSupConvOrthoNet 4D y sintetiza voz con un tracto vocal fisico en WebAssembly.
          </p>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 8,
            textAlign: 'left',
          }}
        >
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--cfs-radius-sm)',
              border: '1px solid var(--cfs-border-dim)',
              background: 'rgba(5, 8, 19, 0.65)',
            }}
          >
            <div className="cfs-label" style={{ color: 'var(--cfs-accent)' }}>
              Track 4D
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--cfs-text-secondary)', marginTop: 2 }}>
              Procrustes Kabsch + filtro One-Euro 3D
            </div>
          </div>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--cfs-radius-sm)',
              border: '1px solid var(--cfs-border-dim)',
              background: 'rgba(5, 8, 19, 0.65)',
            }}
          >
            <div className="cfs-label" style={{ color: 'var(--cfs-vowel-O)' }}>
              Pitch Brain
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--cfs-text-secondary)', marginTop: 2 }}>
              Hold-Climb, Theremin o MIDI + Autotune
            </div>
          </div>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--cfs-radius-sm)',
              border: '1px solid var(--cfs-border-dim)',
              background: 'rgba(5, 8, 19, 0.65)',
            }}
          >
            <div className="cfs-label" style={{ color: 'var(--cfs-vowel-I)' }}>
              Audio WASM
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--cfs-text-secondary)', marginTop: 2 }}>
              Tracto vocal fisico Chimera en AudioWorklet
            </div>
          </div>
        </div>

        {errorMessage && (
          <div
            className="cfs-badge cfs-badge-danger"
            style={{
              alignSelf: 'center',
              whiteSpace: 'normal',
              padding: '6px 12px',
              borderRadius: 'var(--cfs-radius-sm)',
            }}
          >
            {errorMessage}
          </div>
        )}

        <div className="cfs-launch-actions">
          <button
            type="button"
            className="cfs-btn cfs-btn-primary"
            style={{ padding: '11px 20px', fontSize: '0.78rem' }}
            disabled={isStarting}
            onClick={onStartCamera}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M23 7l-7 5 7 5V7z" />
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
            </svg>
            {isStarting ? 'INICIANDO...' : 'INICIAR CON CAMARA + AUDIO'}
          </button>

          <button
            type="button"
            className="cfs-btn"
            style={{ padding: '11px 20px', fontSize: '0.78rem' }}
            disabled={isStarting}
            onClick={onStartDemo}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
            MODO DEMO SIN CAMARA
          </button>
        </div>

        <div className="cfs-mono" style={{ fontSize: '0.64rem', color: 'var(--cfs-text-muted)' }}>
          Al iniciar se desbloquea WebAudio AudioContext en tu navegador. Todo el procesamiento ocurre localmente.
        </div>
      </div>
    </div>
  );
};
