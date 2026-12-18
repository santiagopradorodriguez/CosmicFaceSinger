import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || String(error) || 'Error desconocido en la interfaz.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('[CosmicFaceSinger ErrorBoundary]', error);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="cfs-overlay" role="alert">
        <div className="cfs-launch-card" style={{ maxWidth: 460 }}>
          <div className="cfs-badge cfs-badge-danger" style={{ alignSelf: 'center' }}>
            RECUPERACION DE SISTEMA
          </div>
          <h1 className="cfs-launch-title" style={{ fontSize: '1.35rem' }}>
            ERROR EN TIEMPO DE EJECUCION
          </h1>
          <div
            className="cfs-mono"
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--cfs-radius-sm)',
              border: '1px solid var(--cfs-border-subtle)',
              background: 'var(--cfs-well-bg)',
              color: '#ff8fa2',
              fontSize: '0.72rem',
              textAlign: 'left',
              wordBreak: 'break-word',
            }}
          >
            {this.state.errorMessage}
          </div>
          <div className="cfs-launch-actions">
            <button
              type="button"
              className="cfs-btn cfs-btn-primary"
              style={{ padding: '10px 22px' }}
              onClick={this.handleReload}
            >
              REINICIAR
            </button>
          </div>
        </div>
      </div>
    );
  }
}
