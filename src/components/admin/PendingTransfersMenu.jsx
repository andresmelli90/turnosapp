import { useEffect, useRef } from "react";
import { Banknote, Check } from "lucide-react";
import { formatDisplayDate } from "../../lib/dates";
import { formatMoney } from "../../lib/format";

/**
 * Icono con badge: señas por transferencia que el cliente ya informó
 * y el local todavía no confirmó.
 */
export function PendingTransfersMenu({
  items = [],
  open,
  onToggle,
  onClose,
  onSelect,
  onConfirm,
  markingPaidId,
}) {
  const ref = useRef(null);
  const count = items.length;

  useEffect(() => {
    if (!open) return;
    function onDoc(e) {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    }
    function onKey(e) {
      if (e.key === "Escape") onClose?.();
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={onToggle}
        className={`relative inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:px-3 ${
          count > 0
            ? "border-accent/40 bg-accent-soft text-accent-text hover:border-accent/60"
            : "border-line bg-surface text-muted hover:bg-surface-2 hover:text-fg"
        }`}
        aria-expanded={open}
        aria-haspopup="true"
        title={
          count > 0
            ? `${count} seña${count === 1 ? "" : "s"} pendiente${count === 1 ? "" : "s"} de confirmación`
            : "Sin señas pendientes de confirmación"
        }
      >
        <Banknote className="h-4 w-4" aria-hidden />
        <span className="hidden lg:inline">Por confirmar</span>
        {count > 0 && (
          <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-accent-fg shadow-sm">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+3.5rem)] z-50 max-h-[min(70dvh,28rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-2 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:max-h-none sm:w-[min(100vw-1.5rem,22rem)] sm:overflow-visible"
        >
          <div className="px-2.5 pb-2 pt-1.5">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">
              Señas pendientes de confirmación
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              El cliente avisó que transfirió. Confirmá cuando veas el crédito.
            </p>
          </div>

          {count === 0 ? (
            <p className="rounded-xl bg-bg/70 px-3 py-4 text-center text-sm text-muted">
              No hay transferencias por confirmar.
            </p>
          ) : (
            <ul className="max-h-[min(60dvh,22rem)] space-y-1.5 overflow-y-auto">
              {items.map((app) => {
                const serviceName = app.services?.name || "Servicio";
                const start = String(app.start_time || "").slice(0, 5);
                const amount = Number(app.deposit_amount ?? 0);
                const confirming = markingPaidId === app.id;

                return (
                  <li
                    key={app.id}
                    className="rounded-xl border border-line bg-bg/60 p-2.5"
                  >
                    <button
                      type="button"
                      className="w-full text-left"
                      onClick={() => onSelect?.(app)}
                    >
                      <p className="truncate text-sm font-extrabold text-fg">
                        {app.client_name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {formatDisplayDate(app.date)} · {start} hs · {serviceName}
                      </p>
                      {amount > 0 && (
                        <p className="mt-1 text-xs font-bold text-accent-text">
                          Seña {formatMoney(amount)}
                        </p>
                      )}
                      {app.transfer_reference && (
                        <p className="mt-1 truncate text-[11px] font-semibold text-fg">
                          Ref: {app.transfer_reference}
                        </p>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={confirming}
                      onClick={() => onConfirm?.(app)}
                      className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-ok/25 bg-ok-soft px-2.5 py-2 text-[11px] font-bold text-ok transition hover:border-ok/50 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden />
                      {confirming ? "Confirmando…" : "Confirmar transferencia"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
