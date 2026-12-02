import { useMemo } from "react";
import { Clock } from "lucide-react";
import { formatMoney } from "../../lib/format";
import { useRadioKeyboard } from "../../hooks/useRadioKeyboard";

export function ServiceSelector({ services = [], selectedServiceId, onSelect, getDeposit }) {
  const ids = useMemo(() => services.map((s) => s.id), [services]);
  const onKeyDown = useRadioKeyboard(ids, selectedServiceId, onSelect);

  if (services.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-surface p-5 text-center">
        <p className="text-sm font-semibold text-fg">Este local aún no publicó servicios</p>
        <p className="mt-1 text-xs text-muted">
          Volvé más tarde o escribile al comercio para reservar por WhatsApp.
        </p>
      </div>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Servicio"
      className="space-y-2"
      onKeyDown={onKeyDown}
    >
      {services.map((service) => {
        const selected = service.id === selectedServiceId;
        const deposit = getDeposit?.(service);
        return (
          <button
            key={service.id}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (!selectedServiceId && service.id === ids[0]) ? 0 : -1}
            onClick={() => onSelect(service.id)}
            className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.99] ${
              selected
                ? "border-accent bg-accent-soft ring-1 ring-accent"
                : "border-line bg-surface hover:border-muted/50"
            }`}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-fg">{service.name}</p>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                <Clock className="h-3 w-3" aria-hidden /> {service.duration_minutes} min
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-bold text-accent-text">{formatMoney(service.price)}</p>
              {deposit?.required && (
                <p className="text-[11px] text-muted">Seña {formatMoney(deposit.amount)}</p>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
