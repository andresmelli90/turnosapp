/**
 * Envía email de confirmación / recordatorio / cancelación de un turno vía Resend.
 *
 * Body: {
 *   appointmentId: string,
 *   type?: "confirmation" | "reminder" | "cancellation" | "reschedule",
 *   reason?: string
 * }
 *
 * Secrets: RESEND_API_KEY, EMAIL_FROM, APP_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { buildPayloadFromAppointment, sendWithResend } from "../_shared/email.ts";

function parseType(
  raw: unknown,
): "confirmation" | "reminder" | "cancellation" | "reschedule" {
  if (raw === "cancellation") return "cancellation";
  if (raw === "reminder") return "reminder";
  if (raw === "reschedule") return "reschedule";
  return "confirmation";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(req) });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const appUrl = Deno.env.get("APP_URL") || "";
    if (!supabaseUrl || !serviceKey) {
      return json(req, { error: "missing_env" }, 500);
    }

    const body = await req.json().catch(() => ({}));
    const appointmentId = String(body.appointmentId ?? "");
    const type = parseType(body.type);
    const reason =
      typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";

    if (!appointmentId) return json(req, { error: "missing_appointmentId" }, 400);

    const admin = createClient(supabaseUrl, serviceKey);
    const built = await buildPayloadFromAppointment(admin, appointmentId, type, appUrl, {
      reason: reason || null,
    });
    if (!built) return json(req, { ok: true, skipped: "no_email" });

    const { appointment, payload } = built;

    // Solo confirmación evita duplicados; recordatorio se puede reenviar a demanda
    if (type === "confirmation" && appointment.email_confirmation_sent_at) {
      return json(req, { ok: true, skipped: "already_sent" });
    }

    await sendWithResend(payload);

    const now = new Date().toISOString();
    const patch =
      type === "confirmation"
        ? { email_confirmation_sent_at: now }
        : type === "reminder"
          ? { email_reminder_sent_at: now }
          : {};

    if (Object.keys(patch).length) {
      await admin.from("appointments").update(patch).eq("id", appointmentId);
    }

    return json(req, { ok: true });
  } catch (err) {
    console.error("send-appointment-email:", err);
    return json(req, { error: String((err as Error)?.message ?? err) }, 500);
  }
});
