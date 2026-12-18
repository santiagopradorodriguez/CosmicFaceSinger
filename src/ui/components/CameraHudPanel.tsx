import React, { useEffect, useRef } from 'react';
import { FacialFrameState, VOWEL_COLORS, VOWEL_IDS, VowelId } from '../../types/contracts';

export interface CameraHudPanelProps {
  frame: FacialFrameState;
  sourceMode: 'webcam' | 'simulator';
  videoRef: React.RefObject<HTMLVideoElement>;
  cameraError: string | null;
  onDismissCameraError?: () => void;
  selectedSimVowel: VowelId | null;
  isSimHolding: boolean;
  onToggleSource: (source: 'webcam' | 'simulator') => void;
  onCalibrateRest: () => void;
  onSimVowelDown: (vowel: VowelId) => void;
  onSimVowelUp: () => void;
  onToggleSimHold: () => void;
}

const BONY_ANCHOR_INDICES = new Set([1, 4, 6, 168, 10, 33, 133, 362, 263]);
const MOUTH_OUTER_INDICES = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185, 61,
];

const CHANNEL_LABELS = ['CH0', 'CH1', 'CH2', 'CH3', 'CH4', 'CH5'];

export const CameraHudPanel: React.FC<CameraHudPanelProps> = ({
  frame,
  sourceMode,
  videoRef,
  cameraError,
  onDismissCameraError,
  selectedSimVowel,
  isSimHolding,
  onToggleSource,
  onCalibrateRest,
  onSimVowelDown,
  onSimVowelUp,
  onToggleSimHold,
}) => {
  const overlayRef = useRef<HTMLCanvasElement | null>(null);

  // Ensure iOS Safari recognizes inline playback attribute
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    videoEl.setAttribute('playsinline', 'true');
    videoEl.setAttribute('webkit-playsinline', 'true');
    videoEl.muted = true;
  }, [videoRef]);

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Sync overlay canvas backing dimensions with live video aspect ratio
    // so portrait mobile streams never stretch landmarks.
    const videoEl = videoRef.current;
    if (
      sourceMode === 'webcam' &&
      videoEl &&
      videoEl.videoWidth > 0 &&
      videoEl.videoHeight > 0
    ) {
      if (canvas.width !== videoEl.videoWidth || canvas.height !== videoEl.videoHeight) {
        canvas.width = videoEl.videoWidth;
        canvas.height = videoEl.videoHeight;
      }
    } else if (canvas.width !== 320 || canvas.height !== 240) {
      canvas.width = 320;
      canvas.height = 240;
    }

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (sourceMode === 'webcam' && frame.landmarks2d && frame.landmarks2d.length > 0) {
      // Draw subtle cyber reticle
      ctx.strokeStyle = 'rgba(102, 252, 241, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(w / 2, 10);
      ctx.lineTo(w / 2, h - 10);
      ctx.moveTo(10, h / 2);
      ctx.lineTo(w - 10, h / 2);
      ctx.stroke();

      // Draw mouth contour
      const pts = frame.landmarks2d;
      if (pts.length > 409) {
        ctx.strokeStyle = VOWEL_COLORS[frame.topVowel] || '#66FCF1';
        ctx.lineWidth = 2;
        ctx.beginPath();
        MOUTH_OUTER_INDICES.forEach((idx, i) => {
          const p = pts[idx];
          if (!p) return;
          const x = p[0] * w;
          const y = p[1] * h;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }

      // Draw sparse landmark dots, highlighting bony anchor ridge
      for (let i = 0; i < pts.length; i += 4) {
        const p = pts[i];
        if (!p) continue;
        const isAnchor = BONY_ANCHOR_INDICES.has(i);
        ctx.fillStyle = isAnchor ? '#66FCF1' : 'rgba(156, 176, 209, 0.32)';
        const r = isAnchor ? 2.6 : 1.1;
        ctx.beginPath();
        ctx.arc(p[0] * w, p[1] * h, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Guarantee all bony anchors are rendered
      BONY_ANCHOR_INDICES.forEach((idx) => {
        const p = pts[idx];
        if (!p) return;
        ctx.fillStyle = '#66FCF1';
        ctx.beginPath();
        ctx.arc(p[0] * w, p[1] * h, 2.8, 0, Math.PI * 2);
        ctx.fill();
      });
      return;
    }

    // Simulator HUD visualization
    if (sourceMode === 'simulator') {
      const cx = w / 2;
      const cy = h / 2;
      const color = VOWEL_COLORS[frame.topVowel] || '#66FCF1';
      ctx.strokeStyle = 'rgba(102, 252, 241, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(w, h) * 0.34, 0, Math.PI * 2);
      ctx.stroke();

      // Stylized cyber face wireframe reacting to jawOpen / lipRoundness / smileWidth
      const rx = 44;
      const ry = 56;
      ctx.strokeStyle = 'rgba(102, 252, 241, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Eyebrows lifted by eyebrowLift
      const browLiftPx = Math.min(10, Math.max(-4, frame.eyebrowLift * 14));
      ctx.strokeStyle = '#00D4FF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 26, cy - 22 - browLiftPx);
      ctx.lineTo(cx - 10, cy - 25 - browLiftPx);
      ctx.moveTo(cx + 10, cy - 25 - browLiftPx);
      ctx.lineTo(cx + 26, cy - 22 - browLiftPx);
      ctx.stroke();

      // Eyes
      ctx.fillStyle = '#66FCF1';
      ctx.beginPath();
      ctx.arc(cx - 17, cy - 12, 2.5, 0, Math.PI * 2);
      ctx.arc(cx + 17, cy - 12, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Mouth reacting to vowel articulation
      const mouthW = 10 + Math.max(0, Math.min(1, frame.smileWidth)) * 18 - Math.max(0, Math.min(1, frame.lipRoundness)) * 7;
      const mouthH = 2.5 + Math.max(0, Math.min(1, frame.jawOpen)) * 16;
      ctx.strokeStyle = color;
      ctx.fillStyle = `${color}33`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 20, Math.max(5, mouthW), mouthH, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }, [frame, sourceMode]);

  return (
    <section className="cfs-panel" style={{ flex: '1 1 auto' }}>
      <div className="cfs-panel-header">
        <h2 className="cfs-panel-title">SENSOR FACIAL 6CH</h2>
        <div className="cfs-segmented">
          <button
            type="button"
            className={`cfs-seg-btn ${sourceMode === 'webcam' ? 'is-active' : ''}`}
            onClick={() => onToggleSource('webcam')}
          >
            CAMARA
          </button>
          <button
            type="button"
            className={`cfs-seg-btn ${sourceMode === 'simulator' ? 'is-active' : ''}`}
            onClick={() => onToggleSource('simulator')}
          >
            SIM
          </button>
        </div>
      </div>

      <div className="cfs-panel-body cfs-stack" style={{ gap: 8, overflowY: 'auto' }}>
        <div className="cfs-cam-viewport">
          <video
            ref={videoRef}
            className="cfs-cam-video"
            autoPlay
            playsInline
            muted
            style={{ opacity: sourceMode === 'webcam' ? 0.72 : 0 }}
          />
          <canvas ref={overlayRef} className="cfs-cam-overlay" width={320} height={240} />

          <div
            style={{
              position: 'absolute',
              top: 6,
              left: 6,
              right: 6,
              display: 'flex',
              justifyContent: 'space-between',
              pointerEvents: 'none',
            }}
          >
            <span className={`cfs-badge ${frame.isArticulating ? 'cfs-badge-ok' : ''}`}>
              {frame.topVowel} {Math.round(frame.confidence * 100)}%
            </span>
            <span className="cfs-badge cfs-mono">{Math.round(frame.fps)} FPS</span>
          </div>

          {sourceMode === 'simulator' && (
            <div
              className="cfs-mono"
              style={{
                position: 'absolute',
                bottom: 5,
                left: 8,
                fontSize: '0.58rem',
                color: 'var(--cfs-text-muted)',
                pointerEvents: 'none',
              }}
            >
              MODO SIMULADOR VIRTUAL
            </div>
          )}
        </div>

        {cameraError && (
          <div
            className="cfs-badge cfs-badge-warn"
            style={{
              whiteSpace: 'normal',
              borderRadius: 'var(--cfs-radius-sm)',
              padding: '5px 8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
            <span style={{ flex: '1 1 auto', lineHeight: 1.35 }}>{cameraError}</span>
            {onDismissCameraError && (
              <button
                type="button"
                className="cfs-btn cfs-btn-sm"
                style={{ padding: '1px 6px', fontSize: '0.6rem', flexShrink: 0 }}
                onClick={onDismissCameraError}
                aria-label="Cerrar aviso de camara"
              >
                X
              </button>
            )}
          </div>
        )}

        <div className="cfs-row-between">
          <span className="cfs-label">Canales Cinematicos</span>
          <span className="cfs-mono" style={{ fontSize: '0.62rem', color: 'var(--cfs-accent)' }}>
            S = {frame.kinematicNormS.toFixed(2)}
          </span>
        </div>

        <div className="cfs-channel-bars" aria-label="Barras de canales cinematicos CH0 a CH5">
          {frame.channels6.map((val, idx) => {
            const pct = Math.max(4, Math.min(100, Math.round(Math.abs(val) * 52 + 6)));
            return (
              <div className="cfs-ch-col" key={CHANNEL_LABELS[idx]}>
                <div className="cfs-ch-track">
                  <div className="cfs-ch-fill" style={{ height: `${pct}%` }} />
                </div>
                <span className="cfs-ch-lbl">{CHANNEL_LABELS[idx]}</span>
              </div>
            );
          })}
        </div>

        <div className="cfs-row-between cfs-mono" style={{ fontSize: '0.62rem', color: 'var(--cfs-text-secondary)' }}>
          <span>Y:{frame.headPose.yawDeg.toFixed(0)}°</span>
          <span>P:{frame.headPose.pitchDeg.toFixed(0)}°</span>
          <span>R:{frame.headPose.rollDeg.toFixed(0)}°</span>
          <span className={frame.calibrated ? '' : 'cfs-badge-warn'}>
            {frame.calibrated ? 'CAL OK' : 'SIN CAL'}
          </span>
        </div>

        <button
          type="button"
          className="cfs-btn cfs-btn-sm cfs-btn-block"
          onClick={onCalibrateRest}
        >
          CALIBRAR REPOSO
        </button>

        <div className="cfs-stack" style={{ gap: 5, marginTop: 2 }}>
          <div className="cfs-row-between">
            <span className="cfs-label">Pads Gestuales Virtuales</span>
            <button
              type="button"
              className={`cfs-btn cfs-btn-sm ${isSimHolding ? 'cfs-btn-ok' : ''}`}
              style={{ padding: '2px 7px', fontSize: '0.6rem' }}
              onClick={onToggleSimHold}
              data-testid="sim-hold-toggle"
            >
              {isSimHolding ? 'SOSTENIENDO' : 'SOSTENER/CANTAR'}
            </button>
          </div>
          <div className="cfs-vowel-pads">
            {VOWEL_IDS.map((vowel) => {
              const isActive =
                selectedSimVowel === vowel || (frame.isArticulating && frame.topVowel === vowel);
              return (
                <button
                  key={vowel}
                  type="button"
                  className={`cfs-vowel-pad ${isActive ? 'is-active' : ''}`}
                  data-vowel={vowel}
                  data-testid={`pad-vowel-${vowel}`}
                  onPointerDown={() => onSimVowelDown(vowel)}
                  onPointerUp={() => {
                    if (!isSimHolding) onSimVowelUp();
                  }}
                  onPointerLeave={() => {
                    if (!isSimHolding && selectedSimVowel === vowel) onSimVowelUp();
                  }}
                  onClick={() => {
                    if (isSimHolding) {
                      onSimVowelDown(vowel);
                    }
                  }}
                >
                  {vowel}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
