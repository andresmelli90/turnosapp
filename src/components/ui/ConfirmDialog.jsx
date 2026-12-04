import { useEffect, useRef } from "react";

/** Reemplaza window.confirm(): accesible, con foco atrapado, Escape y click afuera para cerrar. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Volver",
  danger = false,
  loading = false,
  children,
  onConfirm,
  onCancel,
}) {
  const cancelRef = useRef(null);
  const panelRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const wasOpenRef = useRef(false);
  onCancelRef.current = onCancel;

  // Enfocar solo al pasar de cerrado → abierto (nunca en re-renders por tipeo).
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (justOpened) {
      const panel = panelRef.current;
      const firstField = panel?.querySelector?.(
        "textarea, input:not([type='hidden']), select"
      );
      (firstField || cancelRef.current)?.focus?.();
    }

    const onKey = (e) => e.key === "Escape" && onCancelRef.current?.();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onCancel?.()}
    >
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className="pop-in flex max-h-[min(92dvh,100%)] w-full max-w-sm flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl sm:rounded-2xl"
      >
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 pb-3">
          <div className="space-y-1.5">
            <h2 id="confirm-title" className="text-base font-semibold text-fg">
              {title}
            </h2>
            {description && <p className="text-sm text-muted">{description}</p>}
          </div>
          {children}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-fg transition hover:bg-surface-2 disabled:opacity-50 sm:w-auto"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`inline-flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 sm:w-auto ${
              danger
                ? "bg-bad text-white hover:opacity-90"
                : "bg-accent text-accent-fg hover:opacity-90"
            }`}
          >
            {loading ? "Procesando…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
