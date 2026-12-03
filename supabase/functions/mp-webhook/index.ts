import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildPayloadFromAppointment, sendWithResend } from "../_shared/email.ts";
import { getTenantMpToken } from "../_shared/mp.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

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
    const webhookSecret = Deno.env.get("MP_WEBHOOK_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!webhookSecret || !supabaseUrl || !serviceRoleKey) {
      console.error("Faltan variables de entorno (MP_WEBHOOK_SECRET, SUPABASE_*).");
      return new Response(JSON.stringify({ ok: false }), { status: 500 });
    }

    const url = new URL(req.url);
    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const topic = String(
      body.type ?? body.topic ?? url.searchParams.get("type") ?? url.searchParams.get("topic") ?? "",
    );
    const paymentId = String(
      (body.data as Record<string, unknown> | undefined)?.id ??
        url.searchParams.get("data.id") ??
        url.searchParams.get("id") ??
        "",
    );

    if (topic !== "payment" || !paymentId) return ok({ ok: true, ignored: true });

    if (!(await isValidSignature(req, paymentId, webhookSecret))) {
      console.warn("Firma inválida en webhook, payment:", paymentId);
      return new Response(JSON.stringify({ ok: false, error: "invalid_signature" }), { status: 401 });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);

    // appointmentId viaja en notification_url para resolver el token del comercio
    // antes de consultar el pago (el token es del vendedor, no de la plataforma).
    const appointmentHint = String(
      url.searchParams.get("appointmentId") ??
        (body as Record<string, unknown>).external_reference ??
        "",
    );

    let tenantId: string | null = null;
    let appointmentIdHint: string | null = UUID_RE.test(appointmentHint) ? appointmentHint : null;

    if (appointmentIdHint) {
      const { data: hintAppt } = await admin
        .from("appointments")
        .select("id, tenant_id")
        .eq("id", appointmentIdHint)
        .maybeSingle();
      if (hintAppt) tenantId = hintAppt.tenant_id;
    }

    if (!tenantId) {
      const { data: byPay } = await admin
        .from("appointments")
        .select("id, tenant_id")
        .eq("mp_payment_id", String(paymentId))
        .maybeSingle();
      if (byPay) {
        tenantId = byPay.tenant_id;
        appointmentIdHint = byPay.id;
      }
    }

    if (!tenantId) {
      console.error("Webhook sin tenant resoluble para payment", paymentId);
      return new Response(JSON.stringify({ ok: false, error: "unknown_tenant" }), { status: 502 });
    }

    let mpAccessToken: string;
    try {
      mpAccessToken = await getTenantMpToken(admin, tenantId);
    } catch (err) {
      console.error("Sin token MP para tenant", tenantId, err);
      return new Response(JSON.stringify({ ok: false }), { status: 502 });
    }

    const payRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
      headers: { Authorization: `Bearer ${mpAccessToken}` },
    });
    if (!payRes.ok) {
      console.error("Error consultando pago:", paymentId, payRes.status);
      return new Response(JSON.stringify({ ok: false }), { status: 502 });
    }
    const payment = await payRes.json();
    const appointmentId = String(payment.external_reference || appointmentIdHint || "");
    if (!appointmentId || !UUID_RE.test(appointmentId)) {
      return ok({ ok: true, missingReference: true });
    }

    if (payment.status !== "approved") return ok({ ok: true, status: payment.status });

    const { data: appt, error } = await admin
      .from("appointments")
      .select("id, status, payment_status, deposit_amount, mp_payment_id, tenant_id")
      .eq("id", appointmentId)
      .single();

    if (error || !appt) {
      console.error("Turno no encontrado para pago", paymentId, appointmentId);
      return ok({ ok: true, unknownAppointment: true });
    }

    if (appt.tenant_id !== tenantId) {
      console.error("Tenant mismatch en webhook", { paymentId, appointmentId });
      return ok({ ok: true, tenantMismatch: true });
    }

    if (appt.payment_status === "paid" && appt.mp_payment_id === String(payment.id)) {
      return ok({ ok: true, duplicate: true });
    }

    const expected = Number(appt.deposit_amount ?? 0);
    if (payment.currency_id !== "ARS" || Number(payment.transaction_amount) + 0.001 < expected) {
      console.error("Monto/moneda no coinciden", {
        paymentId,
        expected,
        got: payment.transaction_amount,
        cur: payment.currency_id,
      });
      return ok({ ok: true, amountMismatch: true });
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
        return new Response(JSON.stringify({ ok: false }), { status: 500 });
      }
      await trySendConfirmation(admin, appt.id);
      return ok();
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
    } else {
      await trySendConfirmation(admin, appt.id);
    }
    return ok();
  } catch (err) {
    console.error("Webhook error:", err);
    return new Response(JSON.stringify({ ok: false }), { status: 500 });
  }
});
