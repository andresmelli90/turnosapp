import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { createAfipGateway } from "../_shared/afipGateway.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return json({ error: "missing_auth" }, 401);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData.user) return json({ error: "unauthorized" }, 401);

    const body = await req.json();
    const invoiceId = String(body.invoiceId ?? "");
    if (!invoiceId) return json({ error: "missing_invoice_id" }, 400);

    const { data: tenant } = await supabase
      .from("tenants")
      .select("*")
      .eq("user_id", userData.user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!tenant) return json({ error: "no_tenant" }, 400);

    const { data: invoice, error: invErr } = await supabase
      .from("invoices")
      .select("*, customers(*), invoice_items(*)")
      .eq("id", invoiceId)
      .eq("tenant_id", tenant.id)
      .single();
    if (invErr || !invoice) return json({ error: "invoice_not_found" }, 404);
    if (invoice.status === "authorized") {
      return json({ error: "already_authorized", invoice }, 409);
    }

    const { data: emitter } = await supabase
      .from("emitters")
      .select("*")
      .eq("tenant_id", tenant.id)
      .single();
    if (!emitter) return json({ error: "missing_emitter" }, 400);

    const { data: creds } = await admin
      .from("afip_credentials")
      .select("*")
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    const customer = invoice.customers;
    const items = invoice.invoice_items ?? [];

    // Agrupar IVA por alícuota
    const ivaMap = new Map<number, { base: number; importe: number }>();
    for (const it of items) {
      const id = Number(it.iva_rate_id);
      const cur = ivaMap.get(id) ?? { base: 0, importe: 0 };
      cur.base += Number(it.net_amount);
      cur.importe += Number(it.iva_amount);
      ivaMap.set(id, cur);
    }
    const ivaDetails = [...ivaMap.entries()].map(([Id, v]) => ({
      Id,
      BaseImp: round2(v.base),
      Importe: round2(v.importe),
    }));

    let related = null;
    if (invoice.related_invoice_id) {
      const { data: rel } = await supabase
        .from("invoices")
        .select("voucher_type, punto_venta, number")
        .eq("id", invoice.related_invoice_id)
        .single();
      if (rel?.number) {
        related = { tipo: rel.voucher_type, ptoVta: rel.punto_venta, nro: rel.number };
      }
    }

    const gateway = createAfipGateway();
    const docType = customer?.doc_type ?? 99;
    // Condición IVA receptor ARCA: CF=5, mono=6, RI=1 (aprox. por doc/iva del cliente)
    const condicionIvaReceptorId =
      customer?.iva_condition === "ri" ? 1 : customer?.iva_condition === "monotributo" ? 6 : docType === 99 ? 5 : 5;

    const result = await gateway.createVoucher({
      taxId: emitter.cuit,
      environment: tenant.afip_environment === "prod" ? "prod" : "dev",
      puntoVenta: invoice.punto_venta,
      voucherType: invoice.voucher_type,
      concept: invoice.concept ?? 1,
      docType,
      docNumber: customer?.doc_number ?? "0",
      net: Number(invoice.net_amount),
      iva: Number(invoice.iva_amount),
      total: Number(invoice.total_amount),
      ivaDetails,
      condicionIvaReceptorId,
      related,
      certPem: creds?.cert_pem,
      keyPem: creds?.key_pem,
      cachedTa: creds?.ta_token && creds?.ta_sign
        ? {
          token: creds.ta_token,
          sign: creds.ta_sign,
          expiresAt: creds.ta_expires_at ?? "",
        }
        : null,
      onTaRefresh: async (ta) => {
        await admin.from("afip_credentials").update({
          ta_token: ta.token,
          ta_sign: ta.sign,
          ta_expires_at: ta.expiresAt.toISOString(),
        }).eq("tenant_id", tenant.id);
      },
    });

    const { data: updated, error: updErr } = await supabase
      .from("invoices")
      .update({
        status: "authorized",
        cae: result.cae,
        cae_due: result.caeDue,
        number: result.voucherNumber,
        afip_response: result.raw,
        issued_at: new Date().toISOString(),
        pdf_url: result.pdfBase64 ? `data:application/pdf;base64,${result.pdfBase64}` : null,
        qr_data: result.qrData,
      })
      .eq("id", invoiceId)
      .select("*, customers(*), invoice_items(*)")
      .single();

    if (updErr) return json({ error: updErr.message }, 500);

    return json({ invoice: updated, mock: result.mock === true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: message }, 500);
  }
});

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
