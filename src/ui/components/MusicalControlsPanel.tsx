import React from 'react';
import { MusicalSettings, SoloPitchBehavior, TractVisualState } from '../../types/contracts';

export interface MusicalControlsPanelProps {
  settings: MusicalSettings;
  tract: TractVisualState;
  onUpdateSettings: (patch: Partial<MusicalSettings>) => void;
}

export const MusicalControlsPanel: React.FC<MusicalControlsPanelProps> = ({
  settings,
  tract,
  onUpdateSettings,
}) => {
  const isSolo = settings.mode === 'solo-gesture';

  return (
    <section className="cfs-panel" style={{ flex: '0 0 auto' }}>
      <div className="cfs-panel-header">
        <h2 className="cfs-panel-title">CONTROL MUSICAL</h2>
        <span className="cfs-badge cfs-badge-accent cfs-mono">
          {tract.quantizedNoteName} | {Math.round(tract.glottisFreqHz)} Hz
        </span>
      </div>

      <div className="cfs-panel-body cfs-stack" style={{ gap: 9 }}>
        {isSolo && (
          <>
            <div className="cfs-row-between">
              <span className="cfs-label">Comportamiento Solo</span>
              <div className="cfs-segmented">
                <button
                  type="button"
                  className={`cfs-seg-btn ${settings.soloBehavior === 'hold-climb' ? 'is-active' : ''}`}
                  onClick={() =>
                    onUpdateSettings({ soloBehavior: 'hold-climb' as SoloPitchBehavior })
                  }
                >
                  HOLD-CLIMB
                </button>
                <button
                  type="button"
                  className={`cfs-seg-btn ${settings.soloBehavior === 'head-theremin' ? 'is-active' : ''}`}
                  onClick={() =>
                    onUpdateSettings({ soloBehavior: 'head-theremin' as SoloPitchBehavior })
                  }
                >
                  THEREMIN
                </button>
              </div>
            </div>

            {settings.soloBehavior === 'hold-climb' && (
              <>
                <div className="cfs-control-row">
                  <div className="cfs-control-head">
                    <span className="cfs-label">Velocidad Escalada</span>
                    <span className="cfs-mono" style={{ fontSize: '0.64rem', color: 'var(--cfs-accent)' }}>
                      {settings.climbRateStepsPerSec.toFixed(1)} pasos/s
                    </span>
                  </div>
                  <input
                    className="cfs-slider"
                    type="range"
                    min={0.3}
                    max={5}
                    step={0.1}
                    value={settings.climbRateStepsPerSec}
                    onChange={(e) =>
                      onUpdateSettings({ climbRateStepsPerSec: Number(e.target.value) })
                    }
                  />
                </div>

                <div className="cfs-control-row">
                  <div className="cfs-control-head">
                    <span className="cfs-label">Rango Escalada</span>
                    <span className="cfs-mono" style={{ fontSize: '0.64rem', color: 'var(--cfs-accent)' }}>
                      +{settings.climbRangeSteps} grados
                    </span>
                  </div>
                  <input
                    className="cfs-slider"
                    type="range"
                    min={3}
                    max={14}
                    step={1}
                    value={settings.climbRangeSteps}
                    onChange={(e) =>
                      onUpdateSettings({ climbRangeSteps: Number(e.target.value) })
                    }
                  />
                </div>
              </>
            )}
          </>
        )}

        <div className="cfs-control-row">
          <div className="cfs-control-head">
            <span className="cfs-label">Autotune Speed</span>
            <span className="cfs-mono" style={{ fontSize: '0.64rem', color: 'var(--cfs-accent)' }}>
              {settings.autotuneSpeedMs} ms
            </span>
          </div>
          <input
            className="cfs-slider"
            type="range"
            min={0}
            max={150}
            step={5}
            value={settings.autotuneSpeedMs}
            onChange={(e) => onUpdateSettings({ autotuneSpeedMs: Number(e.target.value) })}
          />
        </div>

        <div className="cfs-control-row">
          <div className="cfs-control-head">
            <span className="cfs-label">Vibrato Cejas</span>
            <span className="cfs-mono" style={{ fontSize: '0.64rem', color: 'var(--cfs-accent)' }}>
              {settings.vibratoDepthCents} cents
            </span>
          </div>
          <input
            className="cfs-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={settings.vibratoDepthCents}
            onChange={(e) => onUpdateSettings({ vibratoDepthCents: Number(e.target.value) })}
          />
        </div>

        <div
          style={{
            borderTop: '1px solid var(--cfs-border-dim)',
            paddingTop: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div className="cfs-row-between">
            <span className="cfs-label">Pad / Arp Cosmico</span>
            <button
              type="button"
              className={`cfs-btn cfs-btn-sm ${settings.backingEnabled ? 'cfs-btn-ok' : ''}`}
              onClick={() => onUpdateSettings({ backingEnabled: !settings.backingEnabled })}
            >
              {settings.backingEnabled ? 'ACTIVO' : 'APAGADO'}
            </button>
          </div>

          <div className="cfs-control-row">
            <div className="cfs-control-head">
              <span className="cfs-label">Tempo BPM</span>
              <span className="cfs-mono" style={{ fontSize: '0.64rem' }}>
                {settings.backingBpm} BPM
              </span>
            </div>
            <input
              className="cfs-slider"
              type="range"
              min={60}
              max={160}
              step={2}
              value={settings.backingBpm}
              onChange={(e) => onUpdateSettings({ backingBpm: Number(e.target.value) })}
            />
          </div>

          <div className="cfs-control-row">
            <div className="cfs-control-head">
              <span className="cfs-label">Volumen Pad</span>
              <span className="cfs-mono" style={{ fontSize: '0.64rem' }}>
                {Math.round(settings.backingVolume * 100)}%
              </span>
            </div>
            <input
              className="cfs-slider"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={settings.backingVolume}
              onChange={(e) => onUpdateSettings({ backingVolume: Number(e.target.value) })}
            />
          </div>
        </div>

        <div
          className="cfs-control-row"
          style={{ borderTop: '1px solid var(--cfs-border-dim)', paddingTop: 8 }}
        >
          <div className="cfs-control-head">
            <span className="cfs-label">Volumen Maestro</span>
            <span className="cfs-mono" style={{ fontSize: '0.64rem', color: 'var(--cfs-accent)' }}>
              {Math.round(settings.masterVolume * 100)}%
            </span>
          </div>
          <input
            className="cfs-slider"
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={settings.masterVolume}
            onChange={(e) => onUpdateSettings({ masterVolume: Number(e.target.value) })}
          />
        </div>
      </div>
    </section>
  );
};
