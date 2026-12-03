import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const MP_TOKEN_URL = "https://api.mercadopago.com/oauth/token";
const REFRESH_SKEW_MS = 7 * 24 * 60 * 60 * 1000; // renovar si faltan < 7 días

export type AdminClient = SupabaseClient;

export function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  return createClient(url, key);
}

export function mpAppConfig() {
  const clientId = Deno.env.get("MP_CLIENT_ID");
  const clientSecret = Deno.env.get("MP_CLIENT_SECRET");
  const redirectUri = Deno.env.get("MP_REDIRECT_URI");
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("Faltan MP_CLIENT_ID / MP_CLIENT_SECRET / MP_REDIRECT_URI");
  }
  return { clientId, clientSecret, redirectUri };
}

export function randomUrlSafe(len = 64) {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export async function pkceChallenge(verifier: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const bytes = new Uint8Array(digest);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user_id?: number | string;
  public_key?: string;
  live_mode?: boolean;
  error?: string;
  message?: string;
  error_description?: string;
};

export async function exchangeAuthorizationCode(code: string, codeVerifier: string) {
  const { clientId, clientSecret, redirectUri } = mpAppConfig();
  const res = await fetch(MP_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  });
  const data = (await res.json()) as TokenResponse;
  if (!res.ok || !data.access_token || !data.refresh_token) {
    console.error("MP oauth code exchange failed:", data);
    throw new Error(data.message || data.error_description || "No se pudo vincular Mercado Pago.");
  }
  return data;
}

async function refreshAccessToken(refreshToken: string) {
  const { clientId, clientSecret } = mpAppConfig();
  const res = await fetch(MP_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });
  const data = (await res.json()) as TokenResponse;
  if (!res.ok || !data.access_token || !data.refresh_token) {
    console.error("MP oauth refresh failed:", data);
    throw new Error("Token de Mercado Pago vencido. Reconectá la cuenta en Configuración.");
  }
  return data;
}

function expiresAtFrom(data: TokenResponse) {
  const seconds = Number(data.expires_in ?? 15552000); // ~180 días default
  return new Date(Date.now() + seconds * 1000).toISOString();
}

export async function saveTenantMpTokens(
  admin: AdminClient,
  tenantId: string,
  data: TokenResponse,
  nickname?: string | null,
) {
  const expiresAt = expiresAtFrom(data);
  const { error: secretErr } = await admin.from("tenant_mp_secrets").upsert({
    tenant_id: tenantId,
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    token_expires_at: expiresAt,
    updated_at: new Date().toISOString(),
  });
  if (secretErr) throw new Error("No se pudieron guardar las credenciales de Mercado Pago.");

  const patch: Record<string, unknown> = {
    mp_collector_id: data.user_id != null ? String(data.user_id) : null,
    mp_connected_at: new Date().toISOString(),
  };
  if (nickname !== undefined) patch.mp_nickname = nickname;

  const { error: tenantErr } = await admin.from("tenants").update(patch).eq("id", tenantId);
  if (tenantErr) throw new Error("No se pudo actualizar el estado de Mercado Pago.");
}

export async function clearTenantMp(admin: AdminClient, tenantId: string) {
  await admin.from("tenant_mp_secrets").delete().eq("tenant_id", tenantId);
  const { error } = await admin
    .from("tenants")
    .update({
      mp_collector_id: null,
      mp_nickname: null,
      mp_connected_at: null,
    })
    .eq("id", tenantId);
  if (error) throw new Error("No se pudo desconectar Mercado Pago.");
}

/** Access token vigente del comercio (refresca si hace falta). */
export async function getTenantMpToken(admin: AdminClient, tenantId: string): Promise<string> {
  const { data, error } = await admin
    .from("tenant_mp_secrets")
    .select("access_token, refresh_token, token_expires_at")
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error || !data?.access_token || !data.refresh_token) {
    throw new Error("Este comercio no tiene Mercado Pago conectado.");
  }

  const expiresMs = data.token_expires_at ? Date.parse(data.token_expires_at) : NaN;
  const needsRefresh =
    Number.isNaN(expiresMs) || expiresMs - Date.now() < REFRESH_SKEW_MS;

  if (!needsRefresh) return data.access_token;

  const refreshed = await refreshAccessToken(data.refresh_token);
  await saveTenantMpTokens(admin, tenantId, refreshed);
  return refreshed.access_token as string;
}

export async function fetchMpNickname(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch("https://api.mercadopago.com/users/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const me = await res.json();
    return (me.nickname || me.email || null) as string | null;
  } catch {
    return null;
  }
}
