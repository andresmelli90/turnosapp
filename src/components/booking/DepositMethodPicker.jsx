import { Building2, CreditCard } from "lucide-react";
import { formatMoney } from "../../lib/format";

/** Selector MP vs transferencia por alias (solo si hay más de un medio). */
export function DepositMethodPicker({
  methods,
  value,
  onChange,
  amount,
  showErrors = false,
}) {
  if (!methods?.both) return null;

  const missing = showErrors && !value;

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-fg">
        ¿Cómo pagás la seña{amount > 0 ? ` de ${formatMoney(amount)}` : ""}?
      </p>
      <div className="grid gap-2">
        <MethodOption
          selected={value === "mercadopago"}
          onSelect={() => onChange("mercadopago")}
          icon={CreditCard}
          title="Mercado Pago"
          hint="Pago online al instante. Tenés 15 minutos."
        />
        <MethodOption
          selected={value === "alias"}
          onSelect={() => onChange("alias")}
          icon={Building2}
          title="Transferencia al alias"
          hint="Te mostramos el alias y el monto. El local confirma cuando ve la transferencia."
        />
      </div>
      {missing && (
        <p className="text-xs font-medium text-bad">Elegí un medio de pago para continuar.</p>
      )}
    </div>
  );
}

function MethodOption({ selected, onSelect, icon: Icon, title, hint }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
        selected
          ? "border-accent bg-accent-soft shadow-sm"
          : "border-line bg-surface hover:border-accent/40"
      }`}
    >
      <span
        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
          selected ? "bg-accent text-accent-fg" : "bg-surface-2 text-muted"
        }`}
      >
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-bold text-fg">{title}</span>
        <span className="mt-0.5 block text-xs text-muted">{hint}</span>
      </span>
      <span
        aria-hidden
        className={`mt-1 ml-auto h-4 w-4 shrink-0 rounded-full border-2 ${
          selected ? "border-accent bg-accent" : "border-line bg-bg"
        }`}
      />
    </button>
  );
}
