import { Component } from "react";

/** Evita la pantalla en blanco ante un error de render: muestra una salida clara. */
export class ErrorBoundary extends Component {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(error, info) { console.error("UI error:", error, info); }
  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg px-4">
        <div role="alert" className="max-w-sm space-y-3 rounded-2xl border border-line bg-surface p-6 text-center">
          <p className="text-base font-semibold text-fg">Algo salió mal</p>
          <p className="text-sm text-muted">Ocurrió un error inesperado. Probá recargar la página.</p>
          <button onClick={() => window.location.reload()} className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-fg">Recargar</button>
        </div>
      </div>
    );
  }
}
