import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'Something unexpected happened.';
    try {
      const parsed = JSON.parse(message);
      if (parsed && parsed.error) {
        message = parsed.error;
      }
    } catch {
      // plain string message
    }
    return { hasError: true, message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen flex items-center justify-center p-6"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          <div className="cero-surface-modal max-w-md w-full squircle-outer p-6 text-center">
            <h2 className="heading-display text-lg">cero hit a snag</h2>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--fg-secondary)' }}>
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="motion-detent mt-5 px-4 py-2 squircle-inner text-sm font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--fg-primary)',
                color: 'var(--bg-canvas)',
              }}
            >
              reload space
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
