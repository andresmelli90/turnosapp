import { AlertTriangle, Banknote, CircleCheck, RotateCcw } from "lucide-react";
import { formatMoney } from "../../lib/format";

/** Estado de seña de un turno, con clases basadas en tokens (sirve para claro y oscuro). */
export function getDepositBadge(appointment) {
  const amount = Number(appointment?.deposit_amount ?? 0);
  const ps = appointment?.payment_status;
  const reported =
    Boolean(appointment?.transfer_reported_at) &&
    appointment?.deposit_method === "alias";

  if (ps === "refund_needed") {
    return { key: "refund", label: "Devolver seña", cls: "border-bad/40 bg-bad-soft text-bad" };
  }
  if (ps === "paid") {
    const via =
      appointment?.deposit_method === "alias"
        ? " · transferencia"
        : appointment?.deposit_method === "mercadopago"
          ? " · MP"
          : "";
    return {
      key: "paid",
      label: amount > 0 ? `Seña paga${via} · ${formatMoney(amount)}` : "Seña paga",
      cls: "border-ok/30 bg-ok-soft text-ok",
    };
  }
  if (reported && (ps === "pending" || appointment?.status === "pending_payment")) {
    return {
      key: "transfer_reported",
      label: amount > 0 ? `Transferencia informada · ${formatMoney(amount)}` : "Transferencia informada",
      cls: "border-accent/40 bg-accent-soft text-accent-text",
    };
  }
  if (ps === "pending" || appointment?.status === "pending_payment") {
    const via =
      appointment?.deposit_method === "alias"
        ? " · alias"
        : appointment?.deposit_method === "mercadopago"
          ? " · MP"
          : "";
    return {
      key: "pending",
      label: amount > 0 ? `Seña pendiente${via} · ${formatMoney(amount)}` : "Seña pendiente",
      cls: "border-warn/30 bg-warn-soft text-warn",
    };
  }
  return { key: "none", label: "Sin seña", cls: "border-line bg-surface-2 text-muted" };
}

/**
 * Icono compacto para chips del calendario según estado de seña / turno.
 * @returns {{ Icon: import("lucide-react").LucideIcon, cls: string, label: string }}
 */
export function getAppointmentStatusIcon(appointment) {
  const badge = getDepositBadge(appointment);

  if (badge.key === "refund") {
    return {
      Icon: RotateCcw,
      cls: "text-bad",
      label: "Hay que devolver la seña",
    };
  }
  if (badge.key === "transfer_reported") {
    return {
      Icon: Banknote,
      cls: "text-accent-text",
      label: "Transferencia informada: falta confirmar",
    };
  }
  if (badge.key === "pending") {
    return {
      Icon: AlertTriangle,
      cls: "text-warn",
      label: "Seña pendiente de pago",
    };
  }
  // paid o sin seña con turno confirmado → ok
  return {
    Icon: CircleCheck,
    cls: "text-ok",
    label: badge.key === "paid" ? "Seña acreditada · turno ok" : "Turno confirmado",
  };
}

/** Texto prearmado para WhatsApp cuando el local acredita la seña. */
export function depositConfirmedWhatsAppText(appointment, businessName) {
  const day = appointment?.date || "";
  const time = String(appointment?.start_time || "").slice(0, 5);
  const amount = Number(appointment?.deposit_amount ?? 0);
  const money = amount
    ? amount.toLocaleString("es-AR", {
        style: "currency",
        currency: "ARS",
        maximumFractionDigits: 0,
      })
    : "";
  return `Hola ${appointment?.client_name || ""}! Confirmamos que recibimos tu seña${
    money ? ` de ${money}` : ""
  }. Tu turno en ${businessName || "el local"} el ${day} a las ${time} hs quedó confirmado. ¡Te esperamos!`;
}
