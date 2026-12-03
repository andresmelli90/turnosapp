import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { adminClient, clearTenantMp } from "../_shared/mp.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Método no permitido." }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) throw new Error("Faltan SUPABASE_URL / SUPABASE_ANON_KEY");

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json(req, { error: "No autenticado." }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !user) return json(req, { error: "No autenticado." }, 401);

    const admin = adminClient();
    const { data: tenant, error: tenantErr } = await admin
      .from("tenants")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (tenantErr || !tenant) {
      return json(req, { error: "Solo el dueño del comercio puede desconectar Mercado Pago." }, 403);
    }

    await clearTenantMp(admin, tenant.id);
    return json(req, { ok: true });
  } catch (err) {
    console.error(err);
    return json(req, { error: err instanceof Error ? err.message : "Error interno." }, 500);
  }
});
