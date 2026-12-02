/**
 * Recordatorios de turnos (email vía Resend).
 *
 * Modos:
 * - Cron / service role: Authorization Bearer <SERVICE_ROLE_KEY>, body { "mode": "cron" }
 *   Envía emails a todos los turnos confirmados de "mañana" (timezone del comercio)
 *   que tengan client_email y aún no recibieron email_reminder_sent_at.
 * - Usuario dueño/staff: lista recordatorios del tenant (compatibilidad) y puede
 *   forzar envío con { "send": true }.
 *
 * Secrets: RESEND_API_KEY, EMAIL_FROM, APP_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { sendWithResend } from "../_shared/email.ts";

function dateInTimezone(timeZone: string, offsetDays = 0) {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(now).map((p) => [p.type, p.value]),
  );
  const base = new Date(`${parts.year}-${parts.month}-${parts.day}T12:00:00`);
  base.setDate(base.getDate() + offsetDays);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(req) });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const appUrl = (Deno.env.get("APP_URL") || "").replace(/\/$/, "");
    const authHeader = req.headers.get("Authorization") || "";
    const body = await req.json().catch(() => ({}));
    const mode = body.mode === "cron" ? "cron" : "user";
    const forceSend = Boolean(body.send) || mode === "cron";

    const admin = createClient(supabaseUrl, serviceKey);
    const isServiceCall =
      authHeader === `Bearer ${serviceKey}` ||
      authHeader.includes(serviceKey);

    let tenantFilter: string | null = null;

    if (mode === "cron") {
      if (!isServiceCall) return json(req, { error: "unauthorized" }, 401);
    } else {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const {
        data: { user },
      } = await userClient.auth.getUser();
      if (!user) return json(req, { error: "unauthorized" }, 401);

      const { data: owned } = await admin
        .from("tenants")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (owned) tenantFilter = owned.id;
      else {
        const { data: mem } = await admin
          .from("tenant_members")
          .select("tenant_id")
          .eq("user_id", user.id)
          .limit(1)
          .maybeSingle();
        tenantFilter = mem?.tenant_id ?? null;
      }
      if (!tenantFilter) return json(req, { error: "no_tenant" }, 403);
    }

    // Cargar tenants activos
    let tenantsQuery = admin
      .from("tenants")
      .select("id, business_name, phone, notify_email, timezone")
      .eq("subscription_status", "active");
    if (tenantFilter) tenantsQuery = tenantsQuery.eq("id", tenantFilter);
    const { data: tenants, error: tErr } = await tenantsQuery;
    if (tErr) throw tErr;

    const sent: string[] = [];
    const skipped: string[] = [];
    const errors: { id: string; error: string }[] = [];

    for (const tenant of tenants ?? []) {
      const tz = tenant.timezone || "America/Argentina/Buenos_Aires";
      const tomorrow = dateInTimezone(tz, 1);

      let q = admin
        .from("appointments")
        .select(
          "id, client_name, client_email, client_phone, date, start_time, end_time, cancel_token, deposit_amount, reminder_sent, email_reminder_sent_at, services(name), stations(name)",
        )
        .eq("tenant_id", tenant.id)
        .eq("date", tomorrow)
        .eq("status", "confirmed")
        .not("client_email", "is", null)
        .is("email_reminder_sent_at", null)
        .order("start_time");

      const { data: rows, error } = await q;
      if (error) throw error;

      for (const row of rows ?? []) {
        if (!row.client_email) {
          skipped.push(row.id);
          continue;
        }

        if (!forceSend) {
          skipped.push(row.id);
          continue;
        }

        try {
          await sendWithResend({
            type: "reminder",
            businessName: tenant.business_name,
            businessPhone: tenant.phone,
            notifyEmail: tenant.notify_email,
            clientName: row.client_name,
            clientEmail: row.client_email,
            serviceName: row.services?.name ?? "Servicio",
            stationName: row.stations?.name,
            date: row.date,
            startTime: row.start_time,
            endTime: row.end_time,
            cancelUrl: row.cancel_token
              ? `${appUrl}/cancel/${row.cancel_token}`
              : null,
            depositAmount: row.deposit_amount,
          });

          await admin
            .from("appointments")
            .update({
              email_reminder_sent_at: new Date().toISOString(),
              reminder_sent: true,
            })
            .eq("id", row.id);

          sent.push(row.id);
        } catch (e) {
          errors.push({ id: row.id, error: String((e as Error)?.message ?? e) });
        }
      }
    }

    return json(req, {
      ok: true,
      mode,
      sent: sent.length,
      skipped: skipped.length,
      errors,
      ids: sent,
    });
  } catch (err) {
    console.error("send-reminders:", err);
    return json(req, { error: String((err as Error)?.message ?? err) }, 500);
  }
});
