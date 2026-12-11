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
    const useSdkSandbox = body.useSdkSandbox !== false;
    const certPem = body.certPem ? String(body.certPem) : null;
    const keyPem = body.keyPem ? String(body.keyPem) : null;
    const environment = body.environment === "prod" ? "prod" : "dev";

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

    if (existing) {
      const { error } = await supabase
        .from("afip_credentials")
        .update({
          use_sdk_sandbox: useSdkSandbox,
          cert_pem: useSdkSandbox ? null : certPem,
          key_pem: useSdkSandbox ? null : keyPem,
        })
        .eq("id", existing.id);
      if (error) return json({ error: error.message }, 500);
    } else {
      const { error } = await supabase.from("afip_credentials").insert({
        tenant_id: tenant.id,
        use_sdk_sandbox: useSdkSandbox,
        cert_pem: useSdkSandbox ? null : certPem,
        key_pem: useSdkSandbox ? null : keyPem,
      });
      if (error) return json({ error: error.message }, 500);
    }

    return json({
      ok: true,
      useSdkSandbox,
      environment,
      hint: useSdkSandbox
        ? "Homologación con CUIT sandbox de Afip SDK (20409378472)."
        : "Certificado propio guardado. Asegurate de habilitar WSFE en ARCA.",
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
