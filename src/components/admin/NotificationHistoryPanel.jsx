import { Bell, CheckCheck, Trash2, X } from "lucide-react";

function formatWhen(at) {
  const ts = Number(at);
  if (!Number.isFinite(ts)) return "";
  const d = new Date(ts);
  const now = Date.now();
  const diffMin = Math.round((now - ts) / 60_000);
  if (diffMin < 1) return "Ahora";
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `Hace ${diffH} h`;
  return d.toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function typeTone(type) {
  if (type === "paid") return "border-ok/30 bg-ok-soft text-ok";
  if (type === "transfer_claimed") return "border-warn/30 bg-warn-soft text-warn";
  if (type === "cancelled") return "border-bad/30 bg-bad-soft text-bad";
  if (type === "rescheduled") return "border-accent/25 bg-accent-soft text-accent-text";
  return "border-accent/25 bg-accent-soft text-accent-text";
}

/**
 * Drawer derecho con historial de avisos en vivo del dashboard.
 */
export function NotificationHistoryPanel({
  open,
  items = [],
  onClose,
  onSelect,
  onMarkAllRead,
  onClear,
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80]">
      <button
        type="button"
        className="absolute inset-0 bg-black/40 backdrop-blur-[1px]"
        aria-label="Cerrar historial de avisos"
        onClick={onClose}
      />

      <aside
        id="notify-history-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notify-history-title"
        className="absolute inset-y-0 right-0 flex w-full max-w-sm flex-col border-l border-line bg-surface shadow-2xl sm:max-w-md"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
              Avisos
            </p>
            <h2 id="notify-history-title" className="text-base font-extrabold text-fg">
              Historial de notificaciones
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line text-fg hover:bg-bg"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-line px-4 py-2">
          <button
            type="button"
            onClick={onMarkAllRead}
            disabled={items.length === 0 || items.every((i) => i.read)}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line px-2.5 text-[11px] font-bold text-fg hover:bg-bg disabled:opacity-40"
          >
            <CheckCheck className="h-3.5 w-3.5" aria-hidden />
            Marcar leídas
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={items.length === 0}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line px-2.5 text-[11px] font-bold text-bad hover:bg-bad-soft disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            Vaciar
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          {items.length === 0 ? (
            <div className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line px-4 text-center">
              <Bell className="h-7 w-7 text-muted" aria-hidden />
              <p className="text-sm font-semibold text-fg">Sin avisos todavía</p>
              <p className="text-xs text-muted">
                Acá van a aparecer reservas nuevas, señas y transferencias informadas.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect?.(item)}
                    className={`w-full rounded-2xl border px-3.5 py-3 text-left transition hover:brightness-[0.98] ${
                      item.read
                        ? "border-line bg-bg/70"
                        : "border-accent/30 bg-accent-soft/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`inline-flex rounded-lg border px-2 py-0.5 text-[10px] font-bold ${typeTone(
                          item.type
                        )}`}
                      >
                        {item.title}
                      </span>
                      <span className="shrink-0 text-[10px] font-medium tabular-nums text-muted">
                        {formatWhen(item.at)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-semibold leading-snug text-fg">
                      {item.message}
                    </p>
                    {!item.read && (
                      <span className="mt-2 inline-block h-1.5 w-1.5 rounded-full bg-accent" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
