import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "npm:@supabase/supabase-js@2"
import {
  applyPreapprovalToBusiness,
  jsonResponse,
  mapMpStatus,
  mpFetch,
  type MpPreapproval,
} from "../_shared/pos_mp.ts"

type Body = {
  preapproval_id?: string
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

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: "Falta configurar Supabase en la función" })
  }
  if (!accessToken) {
    return jsonResponse({ ok: false, error: "Falta configurar MP_ACCESS_TOKEN" })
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

  const preapprovalId = String(body.preapproval_id ?? "").trim()
  if (!preapprovalId) {
    return jsonResponse({ ok: false, error: "Falta preapproval_id" })
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Validar sesión admin (reusa prepare_mp_checkout sin crear cobro).
  const { data: prepared, error: prepareError } = await admin.rpc("prepare_mp_checkout", {
    p_session_token: sessionHeader,
    p_payer_email: null,
  })
  if (prepareError) {
    const message = prepareError.message
      .replace(/^ERROR:\s*/i, "")
      .replace(/^[^:]+:\s*/, "")
      .trim()
    return jsonResponse({ ok: false, error: message || "No se pudo validar la sesión" })
  }

  const prep = prepared as {
    business_id?: string
    external_reference?: string
    already_active?: boolean
  } | null

  const fetched = await mpFetch<MpPreapproval>(`/preapproval/${preapprovalId}`, accessToken)
  if (!fetched.ok || !fetched.data) {
    console.error("sync preapproval fetch failed", fetched.status, fetched.rawText)
    return jsonResponse({
      ok: false,
      error: "No se pudo leer la suscripción en Mercado Pago. Probá de nuevo en unos segundos.",
    })
  }

  const preapproval = fetched.data
  const expectedRef = prep?.external_reference
  if (
    expectedRef &&
    preapproval.external_reference &&
    preapproval.external_reference !== expectedRef
  ) {
    return jsonResponse({
      ok: false,
      error: "Esa suscripción no corresponde a este negocio",
    })
  }

  const { data: applied, error: applyError } = await applyPreapprovalToBusiness(
    admin,
    preapproval,
    preapprovalId,
  )
  if (applyError) {
    console.error("sync apply_mp_subscription_state", applyError)
    return jsonResponse({ ok: false, error: applyError.message })
  }

  const status = mapMpStatus(preapproval.status)
  return jsonResponse({
    ok: true,
    status,
    activated: status === "authorized",
    applied,
    preapproval_id: preapproval.id ?? preapprovalId,
  })
})
