import { formatMoney } from "../../lib/format";
import { formatDisplayDate } from "../../lib/dates";
import { Spinner } from "../ui/Skeleton";

/** Barra inferior fija. Si falta un paso, el botón lleva al paso pendiente en vez de quedar deshabilitado sin explicación. */
export function BookingSummaryBar({
  service,
  date,
  slot,
  deposit,
  depositMethod,
  depositMethods,
  canConfirm,
  submitting,
  missingLabel,
  onMissingClick,
  formId = "public-booking-form",
}) {
  const hasDeposit = Boolean(deposit?.required && Number(deposit.amount) > 0);
  const method = depositMethod || depositMethods?.only || null;
  const dual = Boolean(depositMethods?.both);

  const summary = service
    ? [service.name, date && slot ? `${formatDisplayDate(date)} · ${slot} hs` : null]
        .filter(Boolean)
        .join(" · ")
    : "Elegí un servicio para empezar";

  let cta;
  if (submitting) {
    if (!hasDeposit) cta = "Reservando…";
    else if (method === "alias") cta = "Reservando…";
    else if (method === "mercadopago") cta = "Abriendo pago…";
    else cta = "Continuando…";
  } else if (canConfirm) {
    if (!hasDeposit) cta = "Confirmar turno";
    else if (dual && !method) cta = `Continuar · seña ${formatMoney(deposit.amount)}`;
    else if (method === "alias") cta = `Reservar y ver alias · ${formatMoney(deposit.amount)}`;
    else cta = `Pagar seña ${formatMoney(deposit.amount)}`;
  } else {
    cta = missingLabel ?? "Continuar";
  }

  let hint = null;
  if (hasDeposit && canConfirm && !submitting) {
    if (dual && !method) {
      hint = "Elegí Mercado Pago o transferencia al alias para continuar.";
    } else if (method === "alias") {
      hint = "Después te mostramos el alias y el monto. El local confirma cuando vea la transferencia.";
    } else {
      hint =
        "Pagás con Mercado Pago. Tenés 15 minutos para completar el pago y asegurar tu horario.";
    }
  }

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 px-4 pt-3 backdrop-blur"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto max-w-md space-y-2">
        <div className="flex items-baseline justify-between gap-3 text-xs">
          <p className="truncate text-muted">{summary}</p>
          {service && (
            <p className="shrink-0 font-semibold text-fg">{formatMoney(service.price)}</p>
          )}
        </div>
        <button
          type={canConfirm ? "submit" : "button"}
          form={canConfirm ? formId : undefined}
          onClick={canConfirm ? undefined : onMissingClick}
          disabled={submitting}
          className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-bold transition active:scale-[0.99] disabled:opacity-60 ${
            canConfirm
              ? "bg-accent text-accent-fg shadow-lg shadow-accent/20"
              : "bg-surface-2 text-muted"
          }`}
        >
          {submitting && <Spinner />}
          {cta}
        </button>
        {hint && <p className="text-center text-[11px] text-muted">{hint}</p>}
      </div>
    </div>
  );
}
