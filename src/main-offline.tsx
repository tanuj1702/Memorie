import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class OfflineErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred while opening Memories.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            backgroundColor: '#FAF2F3',
            color: '#2D1920',
            fontFamily:
              '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
          }}
        >
          <div className="memories-fallback-card" style={{ margin: 0 }}>
            <h1>Memories</h1>
            <p>
              Something prevented the page from loading. Please extract the ZIP folder first and
              open <strong>Memories-Offline.html</strong> in Chrome, Edge, or Firefox.
            </p>
            {this.state.message ? <pre>{this.state.message}</pre> : null}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Standalone file:// entry point (no Service Worker registration since file:// forbids SW).
const rootEl = document.getElementById('root');
if (rootEl) {
  rootEl.setAttribute('data-mounted', '1');
  createRoot(rootEl).render(
    <OfflineErrorBoundary>
      <App />
    </OfflineErrorBoundary>
  );
}
