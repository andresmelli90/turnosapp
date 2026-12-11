import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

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
    const certPem = body.certPem ? String(body.certPem).trim() : "";
    const keyPem = body.keyPem ? String(body.keyPem).trim() : "";
    const environment = body.environment === "prod" ? "prod" : "dev";

    if (!certPem || !keyPem) {
      return json({ error: "Se requieren certificado y clave privada PEM." }, 400);
    }
    if (!certPem.includes("BEGIN CERTIFICATE") || !keyPem.includes("BEGIN")) {
      return json({ error: "PEM inválido: revisá que incluyan BEGIN CERTIFICATE / BEGIN PRIVATE KEY." }, 400);
    }

    const { data: tenant } = await supabase
      .from("tenants")
      .select("id")
      .eq("user_id", userData.user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!tenant) return json({ error: "no_tenant" }, 400);

    await supabase
      .from("tenants")
      .update({ afip_environment: environment })
      .eq("id", tenant.id);

    const { data: existing } = await supabase
      .from("afip_credentials")
      .select("id")
      .eq("tenant_id", tenant.id)
      .maybeSingle();

    const payload = {
      use_sdk_sandbox: false,
      cert_pem: certPem,
      key_pem: keyPem,
      ta_token: null as string | null,
      ta_sign: null as string | null,
      ta_expires_at: null as string | null,
    };

    if (existing) {
      const { error } = await supabase
        .from("afip_credentials")
        .update(payload)
        .eq("id", existing.id);
      if (error) return json({ error: error.message }, 500);
    } else {
      const { error } = await supabase.from("afip_credentials").insert({
        tenant_id: tenant.id,
        ...payload,
      });
      if (error) return json({ error: error.message }, 500);
    }

    return json({
      ok: true,
      environment,
      mode: "direct",
      hint: environment === "prod"
        ? "Certificado de producción guardado. Emisión vía WSAA/WSFE directo."
        : "Certificado de homologación guardado. Emisión vía WSAA/WSFE (wsaahomo / wswhomo).",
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
