import {
  adminClient,
  exchangeAuthorizationCode,
  fetchMpNickname,
  saveTenantMpTokens,
} from "../_shared/mp.ts";

function redirect(appUrl: string, query: Record<string, string>) {
  const u = new URL("/admin/settings", appUrl.replace(/\/$/, ""));
  u.searchParams.set("tab", "comercio");
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  return Response.redirect(u.toString(), 302);
}

Deno.serve(async (req) => {
  const appUrl = Deno.env.get("APP_URL");
  if (!appUrl) {
    return new Response("Falta APP_URL", { status: 500 });
  }

  try {
    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const errParam = url.searchParams.get("error");

    if (errParam) {
      return redirect(appUrl, { mp: "error", reason: errParam });
    }
    if (!code || !state) {
      return redirect(appUrl, { mp: "error", reason: "missing_code" });
    }

    const admin = adminClient();
    const { data: row, error } = await admin
      .from("mp_oauth_states")
      .select("state, tenant_id, code_verifier, expires_at")
      .eq("state", state)
      .maybeSingle();

    await admin.from("mp_oauth_states").delete().eq("state", state);

    if (error || !row) {
      return redirect(appUrl, { mp: "error", reason: "invalid_state" });
    }
    if (Date.parse(row.expires_at) <= Date.now()) {
      return redirect(appUrl, { mp: "error", reason: "expired" });
    }

    const tokens = await exchangeAuthorizationCode(code, row.code_verifier);
    const nickname = await fetchMpNickname(tokens.access_token as string);
    await saveTenantMpTokens(admin, row.tenant_id, tokens, nickname);

    // Limpieza de states vencidos
    await admin.from("mp_oauth_states").delete().lt("expires_at", new Date().toISOString());

    return redirect(appUrl, { mp: "ok" });
  } catch (err) {
    console.error(err);
    return redirect(appUrl, { mp: "error", reason: "exchange_failed" });
  }
});
