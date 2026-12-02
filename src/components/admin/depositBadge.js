import { formatMoney } from "../../lib/format";

/** Estado de seña de un turno, con clases basadas en tokens (sirve para claro y oscuro). */
export function getDepositBadge(appointment) {
  const amount = Number(appointment?.deposit_amount ?? 0);
  const ps = appointment?.payment_status;

  if (ps === "refund_needed") {
    return { key: "refund", label: "Devolver seña", cls: "border-bad/40 bg-bad-soft text-bad" };
  }
  if (ps === "paid") {
    return { key: "paid", label: amount > 0 ? `Seña paga · ${formatMoney(amount)}` : "Seña paga", cls: "border-ok/30 bg-ok-soft text-ok" };
  }
  if (ps === "pending" || appointment?.status === "pending_payment") {
    return { key: "pending", label: amount > 0 ? `Seña pendiente · ${formatMoney(amount)}` : "Seña pendiente", cls: "border-warn/30 bg-warn-soft text-warn" };
  }
  return { key: "none", label: "Sin seña", cls: "border-line bg-surface-2 text-muted" };
}
