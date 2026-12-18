import React from 'react';

export interface ArchitectureDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ArchitectureDrawer: React.FC<ArchitectureDrawerProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="cfs-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Arquitectura del sistema"
      onClick={onClose}
    >
      <aside className="cfs-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="cfs-panel-header" style={{ padding: '12px 16px' }}>
          <h2 className="cfs-panel-title" style={{ color: 'var(--cfs-accent)' }}>
            ARQUITECTURA DEL SISTEMA
          </h2>
          <button type="button" className="cfs-btn cfs-btn-sm" onClick={onClose}>
            CERRAR
          </button>
        </div>

        <div className="cfs-drawer-body">
          <section className="cfs-stack" style={{ gap: 6 }}>
            <div className="cfs-label" style={{ color: 'var(--cfs-text-primary)' }}>
              Pipeline Modular en Tiempo Real
            </div>
            <div
              className="cfs-mono"
              style={{
                padding: 10,
                borderRadius: 'var(--cfs-radius-sm)',
                border: '1px solid var(--cfs-border-subtle)',
                background: 'var(--cfs-well-bg)',
                fontSize: '0.68rem',
                lineHeight: 1.65,
                color: 'var(--cfs-accent)',
              }}
            >
              1. MediaPipe FaceLandmarker / Simulador Virtual
              <br />
              2. One-Euro 3D + Procrustes Kabsch (marco oseo)
              <br />
              3. 6 canales cinematicos -&gt; GeoSupConvOrthoNet 4D
              <br />
              4. Vowel-to-Tract (blending continuo de tracto)
              <br />
              5. MusicalBrain (Hold-Climb / Theremin / MIDI + Autotune)
              <br />
              6. Chimera Vocal Synth WASM (AudioWorklet)
            </div>
          </section>

          <section className="cfs-stack" style={{ gap: 4 }}>
            <div className="cfs-label" style={{ color: 'var(--cfs-vowel-E)' }}>
              Decodificador Facial Nandu 4D
            </div>
            <p style={{ margin: 0 }}>
              El modelo <code>GeoSupConvOrthoNet</code> proyecta ventanas de 6 canales cinematicos
              invariantes a postura y escala hacia un espacio latente ortogonal 4D con Isomap y
              clasificador Mahalanobis para las cinco vocales del espanol (A, E, I, O, U).
            </p>
          </section>

          <section className="cfs-stack" style={{ gap: 4 }}>
            <div className="cfs-label" style={{ color: 'var(--cfs-vowel-O)' }}>
              MusicalBrain y Cuantizacion
            </div>
            <p style={{ margin: 0 }}>
              En modo <strong>SOLO GESTOS</strong> el tono escala progresivamente mientras sostienes
              una vocal (Hold-Climb) o responde al cabeceo de la cabeza (Head-Theremin). En modo{' '}
              <strong>GESTOS + TECLADO/MIDI</strong> el teclado define la nota mientras tu rostro
              esculpe el timbre vocal y el vibrato con cejas.
            </p>
          </section>

          <section className="cfs-stack" style={{ gap: 4 }}>
            <div className="cfs-label" style={{ color: 'var(--cfs-vowel-I)' }}>
              Atribucion de Terceros (MIT License)
            </div>
            <p style={{ margin: 0 }}>
              El motor de sintesis por modelado fisico del tracto vocal integra{' '}
              <strong>chimera-vocal-synth</strong> (MIT License, Jameson DH), compilado a
              WebAssembly y ejecutado en AudioWorklet sin dependencias de servidor.
            </p>
          </section>

          <section className="cfs-stack" style={{ gap: 4 }}>
            <div className="cfs-label" style={{ color: 'var(--cfs-vowel-U)' }}>
              Hoja de Ruta: Decodificacion de Palabras
            </div>
            <p style={{ margin: 0 }}>
              La arquitectura desacopla el decodificador de vocales del sintetizador mediante el
              contrato <code>FacialFrameState -&gt; TractVisualState</code>, preparando la futura
              extension a secuencias fonemicas y palabras completas de habla silenciosa.
            </p>
          </section>
        </div>
      </aside>
    </div>
  );
};
