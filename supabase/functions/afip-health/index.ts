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

    const { data: tenant } = await supabase
      .from("tenants")
      .select("id, afip_environment, business_name")
      .eq("user_id", userData.user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const { data: emitter } = tenant
      ? await supabase.from("emitters").select("cuit, legal_name, punto_venta, iva_condition").eq("tenant_id", tenant.id).maybeSingle()
      : { data: null };

    const { data: creds } = tenant
      ? await supabase
        .from("afip_credentials")
        .select("use_sdk_sandbox")
        .eq("tenant_id", tenant.id)
        .maybeSingle()
      : { data: null };

    const { data: authorizedRows } = tenant
      ? await supabase
        .from("invoices")
        .select("id, cae, voucher_type, number, punto_venta, afip_response, issued_at, total_amount")
        .eq("tenant_id", tenant.id)
        .eq("status", "authorized")
        .order("issued_at", { ascending: false })
        .limit(50)
      : { data: [] };

    const rows = authorizedRows ?? [];
    const isMock = (row: { afip_response: unknown }) =>
      Boolean((row.afip_response as { mock?: boolean } | null)?.mock);

    const lastInv = rows[0] ?? null;
    const realCount = rows.filter((r) => !isMock(r)).length;
    const mockCount = rows.length - realCount;
    const lastReal = rows.find((r) => !isMock(r)) ?? null;

    const sdkConfigured = Boolean(Deno.env.get("AFIP_SDK_ACCESS_TOKEN")?.trim());
    const lastMock = lastInv ? isMock(lastInv) : false;

    return json({
      ok: true,
      sdkConfigured,
      mockMode: !sdkConfigured,
      hasResend: Boolean(Deno.env.get("RESEND_API_KEY")?.trim()),
      tenant: tenant
        ? {
            id: tenant.id,
            businessName: tenant.business_name,
            afipEnvironment: tenant.afip_environment ?? "dev",
          }
        : null,
      emitter,
      useSdkSandbox: creds?.use_sdk_sandbox ?? true,
      authorizedCount: rows.length,
      realAuthorizedCount: realCount,
      mockAuthorizedCount: mockCount,
      hasRealCae: realCount > 0,
      lastAuthorized: lastInv
        ? {
            id: lastInv.id,
            cae: lastInv.cae,
            voucherType: lastInv.voucher_type,
            number: lastInv.number,
            puntoVenta: lastInv.punto_venta,
            issuedAt: lastInv.issued_at,
            total: lastInv.total_amount,
            mock: lastMock,
          }
        : null,
      lastRealAuthorized: lastReal
        ? {
            id: lastReal.id,
            cae: lastReal.cae,
            voucherType: lastReal.voucher_type,
            number: lastReal.number,
            puntoVenta: lastReal.punto_venta,
            issuedAt: lastReal.issued_at,
            total: lastReal.total_amount,
            mock: false,
          }
        : null,
      hint: !sdkConfigured
        ? "Falta AFIP_SDK_ACCESS_TOKEN en secrets de Supabase. Sin eso, las emisiones son mock (CAE inventado)."
        : realCount > 0
        ? "Afip SDK conectado y hay al menos un CAE real."
        : "Afip SDK conectado. Emití una factura de prueba para obtener CAE real (los mock anteriores no cuentan).",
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
