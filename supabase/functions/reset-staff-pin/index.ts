import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "npm:@supabase/supabase-js@2"

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
}

type ResetBody = {
  business_code?: string
  staff_id?: string
}

/** Siempre 200 con { ok } para que functions.invoke entregue el body al cliente. */
function jsonResponse(body: Record<string, unknown>, _status = 200) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@")
  if (!local || !domain) return "***"
  const visible = local.slice(0, 1)
  return `${visible}***@${domain}`
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Método no permitido" }, 405)
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  const resendKey = Deno.env.get("RESEND_API_KEY")
  const resendFrom = Deno.env.get("RESEND_FROM") ?? "Ventas <onboarding@resend.dev>"

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: "Falta configurar Supabase en la función" }, 500)
  }
  if (!resendKey) {
    return jsonResponse(
      { ok: false, error: "Falta configurar RESEND_API_KEY en los secrets de la función" },
      500,
    )
  }

  let body: ResetBody
  try {
    body = (await req.json()) as ResetBody
  } catch {
    return jsonResponse({ ok: false, error: "Pedido inválido" }, 400)
  }

  const businessCode = String(body.business_code ?? "").trim()
  const staffId = String(body.staff_id ?? "").trim()
  if (!businessCode || !staffId) {
    return jsonResponse({ ok: false, error: "Faltan el código del negocio o el usuario" }, 400)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data, error } = await admin.rpc("prepare_staff_pin_reset", {
    p_business_code: businessCode,
    p_staff_id: staffId,
  })

  if (error) {
    const message = error.message
      .replace(/^ERROR:\s*/i, "")
      .replace(/^[^:]+:\s*/, "")
      .trim()
    const status =
      message.includes("email de recuperación") ||
      message.includes("administrador") ||
      message.includes("Esperá un momento") ||
      message.includes("no encontrado") ||
      message.includes("Código")
        ? 400
        : 500
    return jsonResponse({ ok: false, error: message || "No se pudo resetear el PIN" }, status)
  }

  const payload = data as {
    email?: string
    business_name?: string
    business_code?: string
    staff_name?: string
    pin?: string
  } | null

  if (!payload?.email || !payload.pin) {
    return jsonResponse({ ok: false, error: "No se pudo preparar el reset de PIN" }, 500)
  }

  const subject = `Contraseña nueva — ${payload.business_name ?? "NivaPOS"}`
  const text = [
    `Hola ${payload.staff_name ?? ""},`.trim(),
    "",
    `Pediste recuperar la contraseña de ${payload.business_name ?? "tu negocio"} (${payload.business_code ?? businessCode}).`,
    "",
    `Tu contraseña nueva es: ${payload.pin}`,
    "",
    "Si no pediste este cambio, iniciá sesión con esta contraseña y cambiala desde la configuración de usuarios.",
  ].join("\n")

  const html = `
    <p>Hola <strong>${escapeHtml(payload.staff_name ?? "")}</strong>,</p>
    <p>Pediste recuperar la contraseña de <strong>${escapeHtml(payload.business_name ?? "tu negocio")}</strong>
    (<code>${escapeHtml(payload.business_code ?? businessCode)}</code>).</p>
    <p>Tu contraseña nueva es:</p>
    <p style="font-size:24px;letter-spacing:0.12em;font-weight:700;font-family:ui-monospace,monospace">${escapeHtml(payload.pin)}</p>
    <p style="color:#666;font-size:14px">Si no pediste este cambio, iniciá sesión con esta contraseña y cambiala desde usuarios.</p>
  `

  const resendRes = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: resendFrom,
      to: [payload.email],
      subject,
      text,
      html,
    }),
  })

  if (!resendRes.ok) {
    let detail = "No se pudo enviar el email"
    try {
      const errBody = (await resendRes.json()) as { message?: string; name?: string }
      if (errBody.message) detail = errBody.message
      if (resendRes.status === 429) {
        detail = "Se alcanzó el límite diario de emails. Probá más tarde."
      }
    } catch {
      // keep default
    }
    return jsonResponse({ ok: false, error: detail }, 502)
  }

  return jsonResponse({
    ok: true,
    sent_to: maskEmail(payload.email),
  })
})

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}
