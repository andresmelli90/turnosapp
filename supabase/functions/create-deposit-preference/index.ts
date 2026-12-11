import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { getTenantMpToken } from "../_shared/mp.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Método no permitido." }, 405);

  try {
    const appUrl = Deno.env.get("APP_URL");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!appUrl || !supabaseUrl || !serviceRoleKey) {
      throw new Error("Faltan variables de entorno en la Edge Function.");
    }

    const { appointmentId } = await req.json().catch(() => ({}));
    if (!appointmentId || !UUID_RE.test(appointmentId)) {
      return json(req, { error: "appointmentId inválido." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: appt, error } = await admin
      .from("appointments")
      .select(
        "id, tenant_id, status, payment_status, deposit_amount, expires_at, date, start_time, mp_preference_id, mp_init_point, services(name), tenants(business_name, slug, mp_connected_at)",
      )
      .eq("id", appointmentId)
      .single();

    if (error || !appt) return json(req, { error: "Turno no encontrado." }, 404);

    if (appt.status !== "pending_payment" || appt.payment_status !== "pending") {
      return json(req, { error: "Este turno no tiene una seña pendiente de pago." }, 409);
    }
    const expiresMs = appt.expires_at ? Date.parse(appt.expires_at) : NaN;
    if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) {
      return json(req, { error: "La reserva venció. Elegí un horario nuevamente." }, 410);
    }

    if (appt.mp_preference_id && appt.mp_init_point) {
      return json(req, {
        preferenceId: appt.mp_preference_id,
        initPoint: appt.mp_init_point,
        reused: true,
      });
    }

    if (!appt.tenants?.mp_connected_at) {
      return json(
        req,
        {
          error:
            "Este comercio todavía no conectó Mercado Pago. No se puede cobrar la seña.",
        },
        503,
      );
    }

    let mpAccessToken: string;
    try {
      mpAccessToken = await getTenantMpToken(admin, appt.tenant_id);
    } catch (tokenErr) {
      return json(
        req,
        {
          error:
            tokenErr instanceof Error
              ? tokenErr.message
              : "Mercado Pago no está disponible para este comercio.",
        },
        503,
      );
    }

    const unitPrice = Number(appt.deposit_amount ?? 0);
    if (!(unitPrice > 0)) return json(req, { error: "Este turno no requiere seña." }, 400);

    const serviceName = appt.services?.name ?? "Turno";
    const businessName = appt.tenants?.business_name ?? "Comercio";
    const payBase = `${appUrl.replace(/\/$/, "")}/pago`;

    const mpRes = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${mpAccessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": appt.id,
      },
      body: JSON.stringify({
        items: [
          {
            id: appt.id,
            title: `Seña - ${serviceName} (${businessName})`.slice(0, 250),
            description: `Turno ${appt.date} ${String(appt.start_time).slice(0, 5)}`,
            quantity: 1,
            currency_id: "ARS",
            unit_price: unitPrice,
          },
        ],
        external_reference: appt.id,
        notification_url: `${supabaseUrl}/functions/v1/turnos-mp-webhook?appointmentId=${appt.id}&source_news=webhooks`,
        back_urls: {
          success: `${payBase}?payment=success&appointmentId=${appt.id}`,
          pending: `${payBase}?payment=pending&appointmentId=${appt.id}`,
          failure: `${payBase}?payment=failure&appointmentId=${appt.id}`,
        },
        auto_return: "approved",
        ...(appt.expires_at
          ? { expires: true, expiration_date_to: new Date(appt.expires_at).toISOString() }
          : {}),
      }),
    });

    const mp = await mpRes.json();
    if (!mpRes.ok || !mp.init_point) {
      console.error("MP preference error:", mp);
      throw new Error("No se pudo crear la preferencia de pago en Mercado Pago.");
    }

    await admin
      .from("appointments")
      .update({ mp_preference_id: mp.id, mp_init_point: mp.init_point })
      .eq("id", appt.id);

    return json(req, { preferenceId: mp.id, initPoint: mp.init_point });
  } catch (err) {
    console.error(err);
    return json(req, { error: err instanceof Error ? err.message : "Error interno." }, 500);
  }
});
