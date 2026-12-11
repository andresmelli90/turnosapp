import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "npm:@supabase/supabase-js@2"
import {
  checkoutUrlFromPreapproval,
  jsonResponse,
  mpFetch,
  normalizeMpBackUrl,
  type MpPreapproval,
} from "../_shared/pos_mp.ts"

type Body = {
  payer_email?: string
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return jsonResponse({ ok: true })
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Método no permitido" })
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  const accessToken = Deno.env.get("MP_ACCESS_TOKEN")
  const planId = Deno.env.get("MP_PREAPPROVAL_PLAN_ID")?.trim() || ""
  const backUrl = Deno.env.get("MP_BACK_URL")?.trim() || ""
  const amountRaw = Deno.env.get("MP_TRANSACTION_AMOUNT")?.trim() || "9990"
  const amount = Number(amountRaw)
  const useSandbox = (Deno.env.get("MP_SANDBOX") ?? "true").toLowerCase() !== "false"
  const testPayerEmail = Deno.env.get("MP_TEST_PAYER_EMAIL")?.trim().toLowerCase() || ""

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: "Falta configurar Supabase en la función" })
  }
  if (!accessToken) {
    return jsonResponse({
      ok: false,
      error: "Falta configurar MP_ACCESS_TOKEN en los secrets de Supabase",
    })
  }
  if (!backUrl) {
    return jsonResponse({
      ok: false,
      error: "Falta configurar MP_BACK_URL (ej. https://tu-app.vercel.app/)",
    })
  }
  const normalizedBackUrl = normalizeMpBackUrl(backUrl)
  if (!Number.isFinite(amount) || amount <= 0) {
    return jsonResponse({ ok: false, error: "MP_TRANSACTION_AMOUNT inválido" })
  }

  const sessionHeader = req.headers.get("x-staff-session")?.trim() || ""
  if (!sessionHeader) {
    return jsonResponse({ ok: false, error: "Tenés que iniciar sesión" })
  }

  let body: Body = {}
  try {
    body = (await req.json()) as Body
  } catch {
    body = {}
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: prepared, error: prepareError } = await admin.rpc("prepare_mp_checkout", {
    p_session_token: sessionHeader,
    p_payer_email: body.payer_email ?? null,
  })

  if (prepareError) {
    const message = prepareError.message
      .replace(/^ERROR:\s*/i, "")
      .replace(/^[^:]+:\s*/, "")
      .trim()
    return jsonResponse({ ok: false, error: message || "No se pudo preparar el checkout" })
  }

  const prep = prepared as {
    already_active?: boolean
    business_id?: string
    business_name?: string
    payer_email?: string
    external_reference?: string
    subscription_ends_at?: string | null
  } | null

  if (!prep?.business_id || !prep.payer_email || !prep.external_reference) {
    return jsonResponse({ ok: false, error: "No se pudo preparar el checkout" })
  }

  if (prep.already_active) {
    return jsonResponse({
      ok: true,
      already_active: true,
      subscription_ends_at: prep.subscription_ends_at ?? null,
      message: "Este negocio ya tiene Pro activo",
    })
  }

  // En sandbox, collector TEST + email real falla con:
  // "Both payer and collector must be real or test users"
  const payerEmail =
    useSandbox && testPayerEmail
      ? testPayerEmail
      : body.payer_email?.trim().toLowerCase() || prep.payer_email

  const reason = `NivaPOS Pro — ${prep.business_name ?? "negocio"}`
  const payload: Record<string, unknown> = {
    reason,
    external_reference: prep.external_reference,
    payer_email: payerEmail,
    back_url: normalizedBackUrl,
    status: "pending",
  }

  if (planId) {
    payload.preapproval_plan_id = planId
  } else {
    payload.auto_recurring = {
      frequency: 1,
      frequency_type: "months",
      transaction_amount: amount,
      currency_id: "ARS",
    }
  }

  const created = await mpFetch<MpPreapproval>("/preapproval", accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  })

  if (!created.ok || !created.data?.id) {
    let detail = "Mercado Pago rechazó la creación de la suscripción"
    const errBody = created.data as { message?: string; error?: string } | null
    if (errBody?.message) detail = errBody.message
    else if (errBody?.error) detail = String(errBody.error)
    const lower = detail.toLowerCase()
    if (lower.includes("both payer and collector") || lower.includes("real or test users")) {
      detail =
        "En modo prueba, el pagador también tiene que ser un usuario de prueba de Mercado Pago. " +
        "Creá un comprador de prueba en Developers y usá ese email (secret MP_TEST_PAYER_EMAIL), " +
        "o pagá con credenciales de producción y un email real."
    }
    console.error("mp preapproval create failed", created.status, created.rawText)
    return jsonResponse({ ok: false, error: detail })
  }

  const checkoutUrl = checkoutUrlFromPreapproval(created.data, useSandbox)
  if (!checkoutUrl) {
    return jsonResponse({
      ok: false,
      error: "Mercado Pago no devolvió un link de pago (init_point)",
    })
  }

  const { error: recordError } = await admin.rpc("record_billing_checkout", {
    p_business_id: prep.business_id,
    p_external_reference: prep.external_reference,
    p_payer_email: payerEmail,
    p_mp_preapproval_id: created.data.id,
    p_mp_plan_id: planId || created.data.preapproval_plan_id || null,
    p_checkout_url: checkoutUrl,
    p_status: "pending",
    p_raw: created.data,
  })

  if (recordError) {
    console.error("record_billing_checkout", recordError)
    return jsonResponse({
      ok: false,
      error: "Se creó el checkout en Mercado Pago pero no se pudo guardar. Reintentá en unos segundos.",
    })
  }

  return jsonResponse({
    ok: true,
    checkout_url: checkoutUrl,
    mp_preapproval_id: created.data.id,
    already_active: false,
  })
})
