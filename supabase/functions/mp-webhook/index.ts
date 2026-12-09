import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getTenantMpToken } from "../_shared/mp.ts";
import { UUID_RE, applyApprovedMpPayment } from "../_shared/confirmPayment.ts";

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
  // MP docs: omitir segmentos vacíos del manifest.
  const segments = [];
  if (id) segments.push(`id:${id}`);
  if (requestId) segments.push(`request-id:${requestId}`);
  segments.push(`ts:${parts.ts}`);
  const manifest = `${segments.join(";")};`;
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

    const result = await applyApprovedMpPayment(admin, payment, {
      appointmentIdHint,
      expectedTenantId: tenantId,
    });

    if (!result.ok) {
      return new Response(JSON.stringify({ ok: false, outcome: result.outcome }), { status: 500 });
    }

    return ok({ ok: true, outcome: result.outcome });
  } catch (err) {
    console.error("Webhook error:", err);
    return new Response(JSON.stringify({ ok: false }), { status: 500 });
  }
});
