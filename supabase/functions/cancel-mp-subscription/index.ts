import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "npm:@supabase/supabase-js@2"
import {
  applyPreapprovalToBusiness,
  jsonResponse,
  mapMpStatus,
  mpFetch,
  type MpPreapproval,
} from "../_shared/pos_mp.ts"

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

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: sessionRow, error: sessionError } = await admin
    .from("staff_sessions")
    .select("staff_id, expires_at")
    .eq("token", sessionHeader)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle()

  if (sessionError || !sessionRow?.staff_id) {
    console.error("cancel session lookup", sessionError)
    return jsonResponse({ ok: false, error: "Tenés que iniciar sesión" })
  }

  const { data: staff, error: staffError } = await admin
    .from("staff")
    .select("id, role, active, business_id")
    .eq("id", sessionRow.staff_id)
    .maybeSingle()

  if (staffError || !staff?.active) {
    return jsonResponse({ ok: false, error: "Tenés que iniciar sesión" })
  }
  if (staff.role !== "admin") {
    return jsonResponse({ ok: false, error: "Solo un administrador puede cancelar la suscripción" })
  }

  const businessId = staff.business_id as string
  const externalReference = `biz:${businessId}`

  const { data: businessRow, error: businessError } = await admin
    .from("businesses")
    .select("id, mp_preapproval_id, subscription_status, subscription_ends_at, plan")
    .eq("id", businessId)
    .maybeSingle()

  if (businessError || !businessRow) {
    return jsonResponse({ ok: false, error: "No se pudo leer el negocio" })
  }

  let preapprovalId = String(businessRow.mp_preapproval_id ?? "").trim()
  if (!preapprovalId) {
    const { data: subRow } = await admin
      .from("billing_subscriptions")
      .select("mp_preapproval_id")
      .eq("business_id", businessId)
      .in("status", ["authorized", "paused", "pending"])
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    preapprovalId = String(subRow?.mp_preapproval_id ?? "").trim()
  }

  if (!preapprovalId) {
    return jsonResponse({
      ok: false,
      error: "Este negocio no tiene una suscripción de Mercado Pago para cancelar",
    })
  }

  const currentStatus = String(businessRow.subscription_status ?? "").toLowerCase()
  if (currentStatus === "cancelled" || currentStatus === "canceled") {
    return jsonResponse({
      ok: true,
      already_cancelled: true,
      message: "La suscripción ya estaba cancelada",
      subscription_ends_at: businessRow.subscription_ends_at,
    })
  }

  let cancelled = await mpFetch<MpPreapproval>(`/preapproval/${preapprovalId}`, accessToken, {
    method: "PUT",
    body: JSON.stringify({ status: "cancelled" }),
  })

  if (!cancelled.ok || !cancelled.data) {
    cancelled = await mpFetch<MpPreapproval>(`/preapproval/${preapprovalId}`, accessToken, {
      method: "PUT",
      body: JSON.stringify({ status: "canceled" }),
    })
  }

  if (!cancelled.ok || !cancelled.data) {
    console.error("cancel preapproval failed", cancelled.status, cancelled.rawText)
    let detail = "Mercado Pago no pudo cancelar la suscripción"
    const errBody = cancelled.data as { message?: string } | null
    if (errBody?.message) detail = errBody.message
    return jsonResponse({ ok: false, error: detail })
  }

  const preapproval: MpPreapproval = {
    ...cancelled.data,
    status: cancelled.data.status || "cancelled",
    external_reference: cancelled.data.external_reference || externalReference,
  }

  const { error: applyError } = await applyPreapprovalToBusiness(admin, preapproval, preapprovalId)
  if (applyError) {
    console.error("cancel apply_mp_subscription_state", applyError)
    return jsonResponse({
      ok: false,
      error:
        "Se canceló en Mercado Pago pero no se pudo actualizar el negocio. Revisá Configuración → Plan.",
    })
  }

  return jsonResponse({
    ok: true,
    already_cancelled: false,
    status: mapMpStatus(preapproval.status),
    subscription_ends_at: businessRow.subscription_ends_at,
    message:
      "Suscripción cancelada. Seguis con Pro hasta el fin del período ya pagado; después no se renueva sola.",
  })
})
