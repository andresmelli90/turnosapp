import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildPayloadFromAppointment, sendWithResend } from "./email.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export { UUID_RE };

type PaymentLike = {
  id?: string | number;
  status?: string;
  currency_id?: string;
  transaction_amount?: number;
  external_reference?: string;
};

async function trySendConfirmation(admin: SupabaseClient, appointmentId: string) {
  try {
    const appUrl = Deno.env.get("APP_URL") || "";
    if (!Deno.env.get("RESEND_API_KEY")) return;
    const built = await buildPayloadFromAppointment(admin, appointmentId, "confirmation", appUrl);
    if (!built || built.appointment.email_confirmation_sent_at) return;
    await sendWithResend(built.payload);
    await admin
      .from("appointments")
      .update({ email_confirmation_sent_at: new Date().toISOString() })
      .eq("id", appointmentId);
  } catch (err) {
    console.error("Email de confirmación falló (no bloquea el pago):", err);
  }
}

/**
 * Aplica un pago MP approved a un turno (idempotente).
 * Misma lógica que usa el webhook y confirm-mp-payment.
 */
export async function applyApprovedMpPayment(
  admin: SupabaseClient,
  payment: PaymentLike,
  opts: { appointmentIdHint?: string | null; expectedTenantId?: string | null } = {},
): Promise<{ ok: boolean; outcome: string; appointmentId?: string }> {
  if (payment.status !== "approved") {
    return { ok: true, outcome: `payment_${payment.status || "unknown"}` };
  }

  const appointmentId = String(
    payment.external_reference || opts.appointmentIdHint || "",
  );
  if (!appointmentId || !UUID_RE.test(appointmentId)) {
    return { ok: true, outcome: "missing_reference" };
  }

  const { data: appt, error } = await admin
    .from("appointments")
    .select("id, status, payment_status, deposit_amount, mp_payment_id, tenant_id")
    .eq("id", appointmentId)
    .single();

  if (error || !appt) {
    return { ok: true, outcome: "unknown_appointment", appointmentId };
  }

  if (opts.expectedTenantId && appt.tenant_id !== opts.expectedTenantId) {
    return { ok: true, outcome: "tenant_mismatch", appointmentId };
  }

  if (appt.payment_status === "paid" && appt.mp_payment_id === String(payment.id)) {
    return { ok: true, outcome: "already_paid", appointmentId };
  }

  const expected = Number(appt.deposit_amount ?? 0);
  if (payment.currency_id !== "ARS" || Number(payment.transaction_amount) + 0.001 < expected) {
    console.error("Monto/moneda no coinciden", {
      paymentId: payment.id,
      expected,
      got: payment.transaction_amount,
      cur: payment.currency_id,
    });
    return { ok: true, outcome: "amount_mismatch", appointmentId };
  }

  const paidFields = {
    payment_status: "paid",
    mp_payment_id: String(payment.id),
    expires_at: null,
  };

  if (appt.status === "pending_payment" || appt.status === "confirmed") {
    const { error: updErr } = await admin
      .from("appointments")
      .update({ ...paidFields, status: "confirmed" })
      .eq("id", appt.id);
    if (updErr) {
      console.error("Error confirmando turno:", updErr);
      return { ok: false, outcome: "update_failed", appointmentId };
    }
    await trySendConfirmation(admin, appt.id);
    return { ok: true, outcome: "confirmed", appointmentId };
  }

  const { error: reviveErr } = await admin
    .from("appointments")
    .update({ ...paidFields, status: "confirmed" })
    .eq("id", appt.id)
    .eq("status", "cancelled");

  if (reviveErr) {
    console.error("Pago tardío sin horario disponible:", appt.id, reviveErr.code);
    await admin
      .from("appointments")
      .update({ payment_status: "refund_needed", mp_payment_id: String(payment.id) })
      .eq("id", appt.id);
    return { ok: true, outcome: "refund_needed", appointmentId };
  }

  await trySendConfirmation(admin, appt.id);
  return { ok: true, outcome: "revived", appointmentId };
}

/** Busca el último pago de MP asociado a external_reference. */
export async function findPaymentByExternalReference(
  mpAccessToken: string,
  externalReference: string,
): Promise<PaymentLike | null> {
  const url = new URL("https://api.mercadopago.com/v1/payments/search");
  url.searchParams.set("external_reference", externalReference);
  url.searchParams.set("sort", "date_created");
  url.searchParams.set("criteria", "desc");
  url.searchParams.set("range", "date_created");
  url.searchParams.set("begin_date", "NOW-7DAYS");
  url.searchParams.set("end_date", "NOW");

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${mpAccessToken}` },
  });
  if (!res.ok) {
    console.error("MP search payments failed:", res.status);
    return null;
  }
  const data = await res.json();
  const results = Array.isArray(data?.results) ? data.results : [];
  // Preferir approved; si no, el más reciente.
  const approved = results.find((p: PaymentLike) => p.status === "approved");
  return approved || results[0] || null;
}
