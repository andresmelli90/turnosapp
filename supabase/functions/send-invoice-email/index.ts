import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({ ok: true });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "missing_auth" }, 401);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return json({ error: "unauthorized" }, 401);

    const body = await req.json();
    const invoiceId = String(body.invoiceId ?? "");
    const toEmail = String(body.toEmail ?? "").trim().toLowerCase();
    const pdfBase64 = body.pdfBase64 ? String(body.pdfBase64) : null;
    if (!invoiceId) return json({ error: "missing_invoice_id" }, 400);
    if (!toEmail || !toEmail.includes("@")) return json({ error: "invalid_email" }, 400);

    const { data: tenant } = await supabase
      .from("tenants")
      .select("id, business_name")
      .eq("user_id", userData.user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!tenant) return json({ error: "no_tenant" }, 400);

    const { data: inv, error: invErr } = await supabase
      .from("invoices")
      .select("*, customers(*), invoice_items(*)")
      .eq("id", invoiceId)
      .eq("tenant_id", tenant.id)
      .single();
    if (invErr || !inv) return json({ error: "invoice_not_found" }, 404);
    if (inv.status !== "authorized") {
      return json({ error: "invoice_not_authorized" }, 400);
    }

    const { data: emitter } = await supabase
      .from("emitters")
      .select("legal_name, cuit")
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from =
      Deno.env.get("RESEND_FROM") ??
      Deno.env.get("EMAIL_FROM") ??
      "NivaFacturación <onboarding@resend.dev>";
    if (!resendKey) return json({ error: "missing_RESEND_API_KEY" }, 500);

    const number = inv.number
      ? `${String(inv.punto_venta).padStart(4, "0")}-${String(inv.number).padStart(8, "0")}`
      : "S/N";
    const customerName = inv.customers?.name ?? "Cliente";
    const business = emitter?.legal_name ?? tenant.business_name;
    const appUrl = (Deno.env.get("APP_URL") ?? "https://niva-facturacion.vercel.app").replace(/\/$/, "");
    const viewUrl = `${appUrl}/app/comprobantes/${inv.id}`;

    const html = `
      <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;color:#0c1a1f">
        <p style="font-size:13px;color:#0d7377;font-weight:700;letter-spacing:.08em;text-transform:uppercase">NivaFacturación</p>
        <h1 style="font-size:22px;margin:8px 0 12px">Comprobante ${escapeHtml(number)}</h1>
        <p style="margin:0 0 16px;color:#445">Te enviamos el comprobante de <strong>${escapeHtml(business)}</strong>.</p>
        <table style="width:100%;border-collapse:collapse;font-size:14px">
          <tr><td style="padding:6px 0;color:#667">Cliente</td><td style="padding:6px 0;text-align:right">${escapeHtml(customerName)}</td></tr>
          <tr><td style="padding:6px 0;color:#667">CAE</td><td style="padding:6px 0;text-align:right">${escapeHtml(inv.cae ?? "—")}</td></tr>
          <tr><td style="padding:6px 0;color:#667">Vto. CAE</td><td style="padding:6px 0;text-align:right">${escapeHtml(inv.cae_due ?? "—")}</td></tr>
          <tr><td style="padding:6px 0;color:#667">Total</td><td style="padding:6px 0;text-align:right;font-weight:700">${Number(inv.total_amount).toLocaleString("es-AR", { style: "currency", currency: "ARS" })}</td></tr>
        </table>
        <p style="margin:20px 0"><a href="${viewUrl}" style="display:inline-block;background:#0d7377;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:700">Ver comprobante</a></p>
        <p style="font-size:12px;color:#889">Powered by Niva®</p>
      </div>
    `;

    const payload: Record<string, unknown> = {
      from,
      to: [toEmail],
      subject: `${business} · Comprobante ${number}`,
      html,
    };
    if (pdfBase64) {
      payload.attachments = [
        {
          filename: `comprobante-${number}.pdf`,
          content: pdfBase64,
        },
      ];
    }

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const resBody = await res.json().catch(() => ({}));
    if (!res.ok) {
      return json({ error: "email_failed", detail: resBody }, 502);
    }

    if (inv.customer_id && inv.customers && !inv.customers.email) {
      await supabase.from("customers").update({ email: toEmail }).eq("id", inv.customer_id);
    }

    return json({ ok: true, id: resBody.id ?? null });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
