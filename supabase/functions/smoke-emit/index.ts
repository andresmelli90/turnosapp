import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { createAfipGateway } from "../_shared/afipGateway.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

/** Emite una Factura C/B de prueba a Consumidor Final (WSAA/WSFE directo). */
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
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return json({ error: "unauthorized" }, 401);

    const { data: tenant } = await supabase
      .from("tenants")
      .select("*")
      .eq("user_id", userData.user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!tenant) return json({ error: "no_tenant" }, 400);

    const { data: emitter } = await supabase
      .from("emitters")
      .select("*")
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    if (!emitter) return json({ error: "missing_emitter" }, 400);

    // Cliente CF de prueba (reutilizable)
    let customerId: string;
    const { data: existingCf } = await supabase
      .from("customers")
      .select("id")
      .eq("tenant_id", tenant.id)
      .eq("doc_type", 99)
      .eq("name", "Consumidor Final (prueba)")
      .maybeSingle();

    if (existingCf) {
      customerId = existingCf.id;
    } else {
      const { data: created, error: cErr } = await supabase
        .from("customers")
        .insert({
          tenant_id: tenant.id,
          name: "Consumidor Final (prueba)",
          doc_type: 99,
          doc_number: "0",
          iva_condition: "cf",
        })
        .select("id")
        .single();
      if (cErr || !created) return json({ error: cErr?.message ?? "customer_failed" }, 500);
      customerId = created.id;
    }

    const net = 100;
    const iva = 21;
    const total = 121;
    const voucherType = emitter.iva_condition === "ri" ? 6 : 11; // B si RI, C si mono/exento

    const { data: draft, error: dErr } = await supabase
      .from("invoices")
      .insert({
        tenant_id: tenant.id,
        customer_id: customerId,
        voucher_type: voucherType,
        punto_venta: emitter.punto_venta,
        status: "draft",
        concept: 1,
        net_amount: net,
        iva_amount: emitter.iva_condition === "monotributo" || emitter.iva_condition === "exento" ? 0 : iva,
        total_amount: emitter.iva_condition === "monotributo" || emitter.iva_condition === "exento" ? net : total,
        notes: "Prueba de homologación NivaFacturación",
      })
      .select()
      .single();
    if (dErr || !draft) return json({ error: dErr?.message ?? "draft_failed" }, 500);

    const itemNet = Number(draft.net_amount);
    const itemIva = Number(draft.iva_amount);
    const { error: iErr } = await supabase.from("invoice_items").insert({
      invoice_id: draft.id,
      description: "Servicio de prueba homologación",
      quantity: 1,
      unit_price: itemNet,
      iva_rate_id: itemIva > 0 ? 5 : 3,
      net_amount: itemNet,
      iva_amount: itemIva,
      total_amount: Number(draft.total_amount),
      sort_order: 0,
    });
    if (iErr) return json({ error: iErr.message }, 500);

    const { data: creds } = await admin
      .from("afip_credentials")
      .select("*")
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    const gateway = createAfipGateway();
    const ivaDetails =
      itemIva > 0
        ? [{ Id: 5, BaseImp: itemNet, Importe: itemIva }]
        : [{ Id: 3, BaseImp: itemNet, Importe: 0 }];

    let result;
    try {
      result = await gateway.createVoucher({
        taxId: emitter.cuit,
        environment: tenant.afip_environment === "prod" ? "prod" : "dev",
        puntoVenta: draft.punto_venta,
        voucherType: draft.voucher_type,
        concept: 1,
        docType: 99,
        docNumber: "0",
        net: itemNet,
        iva: itemIva,
        total: Number(draft.total_amount),
        ivaDetails,
        condicionIvaReceptorId: 5, // Consumidor Final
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
    } catch (afipErr) {
      const message = afipErr instanceof Error ? afipErr.message : String(afipErr);
      await supabase
        .from("invoices")
        .update({
          afip_response: { error: message, at: new Date().toISOString() },
        })
        .eq("id", draft.id);
      return json({ error: message, invoiceId: draft.id }, 500);
    }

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
      .eq("id", draft.id)
      .select("id, cae, number, punto_venta, voucher_type, total_amount, status")
      .single();
    if (updErr) return json({ error: updErr.message }, 500);

    return json({
      ok: true,
      mock: result.mock === true,
      invoice: updated,
      message: result.mock
        ? "Emitido en modo MOCK (falta certificado ARCA)."
        : "Emitido con WSAA/WSFE directo.",
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
