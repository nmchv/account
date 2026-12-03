import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

if (!supabaseUrl || !anonKey || !serviceRoleKey) {
  throw new Error("Missing required Supabase function environment variables");
}

const redirectUris = new Set([
  "https://www.nmchv.ru/",
  "https://www.admin.nmchv.ru/",
  "https://www.appointment.nmchv.ru/",
  "https://www.avatar.nmchv.ru/",
  "https://www.exam.nmchv.ru/",
  "https://www.forms.nmchv.ru/",
  "https://www.game.nmchv.ru/",
  "https://www.geotrainer.nmchv.ru/",
  "https://www.teacher.nmchv.ru/",
  "https://www.tutor.nmchv.ru/",
  "https://www.wiki.nmchv.ru/",
  "http://localhost:5173/",
  "http://127.0.0.1:4173/",
  "http://127.0.0.1:8765/",
  "http://127.0.0.1:8766/",
]);

const allowedOrigins = new Set([
  "https://www.login.nmchv.ru",
  ...[...redirectUris].map((uri) => new URL(uri).origin),
  "http://localhost:8765",
  "http://127.0.0.1:8765",
]);

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function response(
  status: number,
  body: Record<string, unknown>,
  origin: string | null,
): Response {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Vary: "Origin",
  });
  if (origin && allowedOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function tokenEncryptionKey(): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`nmchv-sso-token-encryption-v1:${serviceRoleKey}`),
  );
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptTokens(accessToken: string, refreshToken: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify({ accessToken, refreshToken }));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await tokenEncryptionKey(), plaintext);
  return {
    tokens_ciphertext: bytesToBase64Url(new Uint8Array(ciphertext)),
    tokens_iv: bytesToBase64Url(iv),
  };
}

async function decryptTokens(ciphertext: string, iv: string): Promise<{ accessToken: string; refreshToken: string }> {
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64UrlToBytes(iv) },
    await tokenEncryptionKey(),
    base64UrlToBytes(ciphertext),
  );
  const tokens = JSON.parse(new TextDecoder().decode(plaintext));
  if (typeof tokens.accessToken !== "string" || typeof tokens.refreshToken !== "string") {
    throw new Error("Stored token payload is invalid");
  }
  return tokens;
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") {
    if (!origin || !allowedOrigins.has(origin)) return response(403, { error: "origin_not_allowed" }, null);
    return response(204, {}, origin);
  }
  if (request.method !== "POST") return response(405, { error: "method_not_allowed" }, origin);
  if (!origin || !allowedOrigins.has(origin)) return response(403, { error: "origin_not_allowed" }, null);

  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return response(400, { error: "invalid_json" }, origin);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response(400, { error: "invalid_request" }, origin);
    }

    if (body.action === "create") {
      const redirectUri = body.redirect_uri;
      const state = body.state;
      const refreshToken = body.refresh_token;
      const bearer = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
      if (
        typeof redirectUri !== "string" ||
        !redirectUris.has(redirectUri) ||
        origin !== "https://www.login.nmchv.ru" &&
          origin !== "http://localhost:8765" &&
          origin !== "http://127.0.0.1:8765" ||
        typeof state !== "string" ||
        !/^[A-Za-z0-9_-]{32,128}$/.test(state) ||
        typeof refreshToken !== "string" ||
        refreshToken.length < 20 ||
        refreshToken.length > 2048 ||
        !bearer
      ) {
        return response(400, { error: "invalid_request" }, origin);
      }

      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: `Bearer ${bearer}` } },
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: { user }, error: userError } = await userClient.auth.getUser();
      if (userError || !user) return response(401, { error: "not_authenticated" }, origin);

      const now = new Date();
      const { count, error: countError } = await admin
        .from("nmchv_sso_codes")
        .select("code_hash", { count: "exact", head: true })
        .eq("user_id", user.id)
        .gt("created_at", new Date(now.getTime() - 60_000).toISOString());
      if (countError) throw countError;
      if ((count ?? 0) >= 10) return response(429, { error: "rate_limited" }, origin);

      const { error: cleanupError } = await admin
        .from("nmchv_sso_codes")
        .delete()
        .lt("expires_at", now.toISOString());
      if (cleanupError) throw cleanupError;

      const codeBytes = crypto.getRandomValues(new Uint8Array(32));
      const code = bytesToBase64Url(codeBytes);
      const codeHash = await sha256(code);
      const encryptedTokens = await encryptTokens(bearer, refreshToken);
      const { error: insertError } = await admin.from("nmchv_sso_codes").insert({
        code_hash: codeHash,
        user_id: user.id,
        redirect_uri: redirectUri,
        ...encryptedTokens,
        expires_at: new Date(now.getTime() + 60_000).toISOString(),
      });
      if (insertError) throw insertError;

      return response(200, { code, state, expires_in: 60 }, origin);
    }

    if (body.action === "exchange") {
      const code = body.code;
      const redirectUri = body.redirect_uri;
      if (
        typeof code !== "string" ||
        code.length < 32 ||
        code.length > 128 ||
        typeof redirectUri !== "string" ||
        !redirectUris.has(redirectUri) ||
        new URL(redirectUri).origin !== origin
      ) {
        return response(400, { error: "invalid_request" }, origin);
      }

      const { error: cleanupError } = await admin
        .from("nmchv_sso_codes")
        .delete()
        .lt("expires_at", new Date().toISOString());
      if (cleanupError) throw cleanupError;

      const codeHash = await sha256(code);
      const { data, error } = await admin
        .from("nmchv_sso_codes")
        .delete()
        .eq("code_hash", codeHash)
        .eq("redirect_uri", redirectUri)
        .gt("expires_at", new Date().toISOString())
        .select("tokens_ciphertext,tokens_iv")
        .maybeSingle();
      if (error) throw error;
      if (!data) return response(400, { error: "code_invalid_or_expired" }, origin);
      const tokens = await decryptTokens(data.tokens_ciphertext, data.tokens_iv);

      return response(200, {
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
        token_type: "bearer",
      }, origin);
    }

    return response(400, { error: "invalid_action" }, origin);
  } catch (error) {
    console.error("[nmchv-sso] request failed", error instanceof Error ? error.message : "unknown error");
    return response(500, { error: "internal_error" }, origin);
  }
});
