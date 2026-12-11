import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "npm:@supabase/supabase-js@2"
import {
  applyPreapprovalToBusiness,
  eventIdForWebhook,
  jsonResponse,
  mapMpStatus,
  mpFetch,
  type MpPreapproval,
} from "../_shared/pos_mp.ts"

type WebhookBody = {
  id?: string | number
  type?: string
  topic?: string
  action?: string
  data?: { id?: string | number }
  entity?: string
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return jsonResponse({ ok: true })
  }
  if (req.method !== "POST" && req.method !== "GET") {
    return jsonResponse({ ok: false, error: "Método no permitido" }, 405)
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  const accessToken = Deno.env.get("MP_ACCESS_TOKEN")
  const webhookSecret = (Deno.env.get("POS_MP_WEBHOOK_SECRET") ?? Deno.env.get("MP_WEBHOOK_SECRET"))?.trim() || ""

  if (!supabaseUrl || !serviceRoleKey || !accessToken) {
    return jsonResponse({ ok: false, error: "Falta configurar secrets" }, 500)
  }

  // Validación liviana opcional: si configurás secreto, exigilo en query o header.
  if (webhookSecret) {
    const url = new URL(req.url)
    const qsSecret = url.searchParams.get("secret")
    const headerSecret = req.headers.get("x-webhook-secret")
    if (qsSecret !== webhookSecret && headerSecret !== webhookSecret) {
      return jsonResponse({ ok: false, error: "Webhook no autorizado" }, 401)
    }
  }

  // MP a veces hace GET de verificación al configurar la URL.
  if (req.method === "GET") {
    return jsonResponse({ ok: true })
  }

  let body: WebhookBody = {}
  try {
    body = (await req.json()) as WebhookBody
  } catch {
    body = {}
  }

  const url = new URL(req.url)
  const topic =
    body.topic ||
    body.type ||
    body.entity ||
    url.searchParams.get("topic") ||
    url.searchParams.get("type") ||
    "unknown"
  const resourceId =
    body.data?.id ??
    body.id ??
    url.searchParams.get("id") ??
    url.searchParams.get("data.id")

  const eventId = eventIdForWebhook({
    topic: String(topic),
    id: body.id ?? null,
    action: body.action ?? null,
    dataId: resourceId ?? null,
  })

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: claimed, error: claimError } = await admin.rpc("claim_billing_event", {
    p_mp_event_id: eventId,
    p_topic: String(topic),
    p_payload: body,
  })

  if (claimError) {
    console.error("claim_billing_event", claimError)
    return jsonResponse({ ok: false, error: "No se pudo registrar el evento" }, 500)
  }
  if (claimed === false) {
    return jsonResponse({ ok: true, duplicate: true })
  }

  const topicLower = String(topic).toLowerCase()
  const looksLikeSubscription =
    topicLower.includes("subscription") ||
    topicLower.includes("preapproval") ||
    topicLower === "subscription_preapproval" ||
    topicLower === "subscription_authorized_payment"

  if (!looksLikeSubscription && !resourceId) {
    return jsonResponse({ ok: true, ignored: true })
  }

  // authorized_payment: buscar el payment y luego el preapproval vinculado si viene.
  let preapprovalId = resourceId != null ? String(resourceId) : ""

  if (topicLower.includes("authorized_payment") || topicLower === "payment") {
    const payment = await mpFetch<{
      id?: string | number
      status?: string
      date_approved?: string
      external_reference?: string
      metadata?: { preapproval_id?: string }
      point_of_interaction?: { transaction_data?: { subscription_id?: string } }
    }>(`/v1/authorized_payments/${preapprovalId}`, accessToken)

    // Algunas notificaciones usan /v1/payments/:id
    const paymentData = payment.ok
      ? payment.data
      : (
          await mpFetch<{
            id?: string | number
            status?: string
            date_approved?: string
            external_reference?: string
          }>(`/v1/payments/${preapprovalId}`, accessToken)
        ).data

    const linked =
      paymentData?.metadata?.preapproval_id ||
      paymentData?.point_of_interaction?.transaction_data?.subscription_id ||
      ""

    if (linked) {
      preapprovalId = String(linked)
    } else if (paymentData?.external_reference) {
      // Sin preapproval id: aplicar por external_reference si el pago está aprobado.
      if (paymentData.status === "approved" || paymentData.status === "processed") {
        const { error: applyPayError } = await admin.rpc("apply_mp_subscription_state", {
          p_external_reference: paymentData.external_reference,
          p_mp_preapproval_id: null,
          p_status: "authorized",
          p_period_ends_at: null,
          p_last_payment_at: paymentData.date_approved ?? new Date().toISOString(),
          p_payer_email: null,
          p_mp_plan_id: null,
          p_raw: paymentData,
        })
        if (applyPayError) {
          console.error("apply_mp_subscription_state payment", applyPayError)
          return jsonResponse({ ok: false, error: applyPayError.message }, 500)
        }
        return jsonResponse({ ok: true, via: "payment" })
      }
      return jsonResponse({ ok: true, ignored: true, reason: "payment_not_approved" })
    }
  }

  if (!preapprovalId) {
    return jsonResponse({ ok: true, ignored: true, reason: "missing_id" })
  }

  const fetched = await mpFetch<MpPreapproval>(`/preapproval/${preapprovalId}`, accessToken)
  if (!fetched.ok || !fetched.data) {
    console.error("preapproval fetch failed", fetched.status, fetched.rawText)
    return jsonResponse({ ok: false, error: "No se pudo verificar la suscripción en Mercado Pago" }, 502)
  }

  const preapproval = fetched.data
  const { data: applied, error: applyError } = await applyPreapprovalToBusiness(
    admin,
    preapproval,
    preapprovalId,
  )

  if (applyError) {
    console.error("apply_mp_subscription_state", applyError)
    return jsonResponse({ ok: false, error: applyError.message }, 500)
  }

  return jsonResponse({ ok: true, applied, status: mapMpStatus(preapproval.status) })
})
