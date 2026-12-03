import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import {
  adminClient,
  mpAppConfig,
  pkceChallenge,
  randomUrlSafe,
} from "../_shared/mp.ts";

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
      return json(req, { error: "Solo el dueño del comercio puede conectar Mercado Pago." }, 403);
    }

    const { clientId, redirectUri } = mpAppConfig();
    const state = randomUrlSafe(48);
    const codeVerifier = randomUrlSafe(64);
    const codeChallenge = await pkceChallenge(codeVerifier);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    const { error: stateErr } = await admin.from("mp_oauth_states").insert({
      state,
      tenant_id: tenant.id,
      code_verifier: codeVerifier,
      expires_at: expiresAt,
    });
    if (stateErr) throw new Error("No se pudo iniciar la vinculación.");

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: "code",
      platform_id: "mp",
      state,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    const authUrl = `https://auth.mercadopago.com/authorization?${params}`;
    return json(req, { authUrl });
  } catch (err) {
    console.error(err);
    return json(req, { error: err instanceof Error ? err.message : "Error interno." }, 500);
  }
});
