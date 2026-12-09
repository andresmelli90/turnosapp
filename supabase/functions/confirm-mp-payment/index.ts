import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { getTenantMpToken } from "../_shared/mp.ts";
import {
  UUID_RE,
  applyApprovedMpPayment,
  findPaymentByExternalReference,
} from "../_shared/confirmPayment.ts";

/**
 * Reconciliación post-redirect de Mercado Pago.
 * El cliente llama esto en /pago con appointmentId + payment_id (si viene en la URL).
 * No confía en el query string: valida el pago real contra la API de MP.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Método no permitido." }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { error: "Configuración incompleta." }, 500);
    }

    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const appointmentId = String(body.appointmentId ?? "");
    const paymentIdRaw = String(
      body.paymentId ?? body.collectionId ?? body.payment_id ?? body.collection_id ?? "",
    ).trim();

    if (!UUID_RE.test(appointmentId)) {
      return json(req, { error: "appointmentId inválido." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: appt, error } = await admin
      .from("appointments")
      .select("id, tenant_id, status, payment_status, mp_payment_id")
      .eq("id", appointmentId)
      .maybeSingle();

    if (error || !appt) {
      return json(req, { error: "Turno no encontrado." }, 404);
    }

    if (appt.payment_status === "paid") {
      return json(req, {
        ok: true,
        outcome: "already_paid",
        status: appt.status,
        payment_status: appt.payment_status,
      });
    }

    let mpAccessToken: string;
    try {
      mpAccessToken = await getTenantMpToken(admin, appt.tenant_id);
    } catch (err) {
      console.error("confirm-mp-payment: sin token MP", appt.tenant_id, err);
      return json(req, { error: "Mercado Pago no disponible para este comercio." }, 503);
    }

    let payment: Record<string, unknown> | null = null;

    if (paymentIdRaw && /^[0-9]+$/.test(paymentIdRaw)) {
      const payRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentIdRaw}`, {
        headers: { Authorization: `Bearer ${mpAccessToken}` },
      });
      if (payRes.ok) {
        payment = await payRes.json();
      } else {
        console.warn("confirm-mp-payment: GET payment falló", paymentIdRaw, payRes.status);
      }
    }

    if (!payment) {
      payment = await findPaymentByExternalReference(mpAccessToken, appointmentId);
    }

    if (!payment) {
      return json(req, {
        ok: true,
        outcome: "payment_not_found",
        status: appt.status,
        payment_status: appt.payment_status,
      });
    }

    // Evitar que un paymentId ajeno confirme otro turno.
    const ref = String(payment.external_reference || "");
    if (ref && ref !== appointmentId) {
      return json(req, { error: "El pago no corresponde a este turno." }, 409);
    }

    const result = await applyApprovedMpPayment(admin, payment, {
      appointmentIdHint: appointmentId,
      expectedTenantId: appt.tenant_id,
    });

    if (!result.ok) {
      return json(req, { error: "No se pudo confirmar el pago.", outcome: result.outcome }, 500);
    }

    const { data: fresh } = await admin
      .from("appointments")
      .select("status, payment_status")
      .eq("id", appointmentId)
      .maybeSingle();

    return json(req, {
      ok: true,
      outcome: result.outcome,
      status: fresh?.status ?? appt.status,
      payment_status: fresh?.payment_status ?? appt.payment_status,
    });
  } catch (err) {
    console.error("confirm-mp-payment error:", err);
    return json(req, { error: "Error interno." }, 500);
  }
});
