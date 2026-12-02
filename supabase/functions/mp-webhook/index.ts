import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildPayloadFromAppointment, sendWithResend } from "../_shared/email.ts";

async function trySendConfirmation(admin: ReturnType<typeof createClient>, appointmentId: string) {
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

const ok = (body: unknown = { ok: true }) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

const encoder = new TextEncoder();

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Valida la firma x-signature que Mercado Pago agrega a cada notificación. */
async function isValidSignature(req: Request, dataId: string, secret: string) {
  const header = req.headers.get("x-signature") ?? "";
  const requestId = req.headers.get("x-request-id") ?? "";
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const [k, ...v] = p.trim().split("=");
      return [k, v.join("=")];
    }),
  );
  if (!parts.ts || !parts.v1) return false;
  const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  const manifest = `id:${id};request-id:${requestId};ts:${parts.ts};`;
  return safeEqual(await hmacHex(secret, manifest), parts.v1);
}

Deno.serve(async (req) => {
  if (req.method === "GET") return new Response("ok", { status: 200 });

  try {
    const mpAccessToken = Deno.env.get("MP_ACCESS_TOKEN");
    const webhookSecret = Deno.env.get("MP_WEBHOOK_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!mpAccessToken || !webhookSecret || !supabaseUrl || !serviceRoleKey) {
      // Falla cerrado: sin secreto no se procesa nada (si no, cualquiera podría "confirmar pagos").
      console.error("Faltan variables de entorno (MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET, SUPABASE_*).");
      return new Response(JSON.stringify({ ok: false }), { status: 500 });
    }

    const url = new URL(req.url);
    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const topic = String(body.type ?? body.topic ?? url.searchParams.get("type") ?? url.searchParams.get("topic") ?? "");
    const paymentId = String(
      (body.data as Record<string, unknown> | undefined)?.id ?? url.searchParams.get("data.id") ?? url.searchParams.get("id") ?? "",
    );

    if (topic !== "payment" || !paymentId) return ok({ ok: true, ignored: true });

    if (!(await isValidSignature(req, paymentId, webhookSecret))) {
      console.warn("Firma inválida en webhook, payment:", paymentId);
      return new Response(JSON.stringify({ ok: false, error: "invalid_signature" }), { status: 401 });
    }

    // Nunca se confía en el body: se consulta el pago real a Mercado Pago.
    const payRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
      headers: { Authorization: `Bearer ${mpAccessToken}` },
    });
    if (!payRes.ok) {
      console.error("Error consultando pago:", paymentId, payRes.status);
      return new Response(JSON.stringify({ ok: false }), { status: 502 }); // MP reintenta
    }
    const payment = await payRes.json();
    const appointmentId = payment.external_reference;
    if (!appointmentId) return ok({ ok: true, missingReference: true });

    // Solo nos interesan los pagos aprobados; el resto se ignora (el cliente puede reintentar en el mismo checkout).
    if (payment.status !== "approved") return ok({ ok: true, status: payment.status });

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: appt, error } = await admin
      .from("appointments")
      .select("id, status, payment_status, deposit_amount, mp_payment_id")
      .eq("id", appointmentId)
      .single();

    if (error || !appt) {
      console.error("Turno no encontrado para pago", paymentId, appointmentId);
      return ok({ ok: true, unknownAppointment: true });
    }

    // Idempotencia: MP puede notificar varias veces el mismo pago.
    if (appt.payment_status === "paid" && appt.mp_payment_id === String(payment.id)) return ok({ ok: true, duplicate: true });

    // Validar monto y moneda contra lo que el servidor guardó al crear la reserva.
    const expected = Number(appt.deposit_amount ?? 0);
    if (payment.currency_id !== "ARS" || Number(payment.transaction_amount) + 0.001 < expected) {
      console.error("Monto/moneda no coinciden", { paymentId, expected, got: payment.transaction_amount, cur: payment.currency_id });
      return ok({ ok: true, amountMismatch: true });
    }

    const paidFields = { payment_status: "paid", mp_payment_id: String(payment.id), expires_at: null };

    if (appt.status === "pending_payment" || appt.status === "confirmed") {
      const { error: updErr } = await admin
        .from("appointments")
        .update({ ...paidFields, status: "confirmed" })
        .eq("id", appt.id);
      if (updErr) {
        console.error("Error confirmando turno:", updErr);
        return new Response(JSON.stringify({ ok: false }), { status: 500 });
      }
      await trySendConfirmation(admin, appt.id);
      return ok();
    }

    // El pago llegó DESPUÉS de que la reserva venció (status = cancelled).
    // Se intenta reactivar; si otra persona ya tomó el horario, se marca para devolver la plata.
    const { error: reviveErr } = await admin
      .from("appointments")
      .update({ ...paidFields, status: "confirmed" })
      .eq("id", appt.id)
      .eq("status", "cancelled");

    if (reviveErr) {
      // 23P01 = exclusion_violation: horario ocupado → requiere devolución manual en Mercado Pago
      console.error("Pago tardío sin horario disponible:", appt.id, reviveErr.code);
      await admin
        .from("appointments")
        .update({ payment_status: "refund_needed", mp_payment_id: String(payment.id) })
        .eq("id", appt.id);
    } else {
      await trySendConfirmation(admin, appt.id);
    }
    return ok();
  } catch (err) {
    console.error("Webhook error:", err);
    return new Response(JSON.stringify({ ok: false }), { status: 500 });
  }
});
