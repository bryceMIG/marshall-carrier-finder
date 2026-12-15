import { officeAccount } from "./gate.mjs";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const PUBLIC_ORIGIN = "https://carrier-finder.apps.grok.bot";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

let certCache;

export function googleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function clientId() {
  return process.env.GOOGLE_CLIENT_ID?.trim() || "";
}

function clientSecret() {
  return process.env.GOOGLE_CLIENT_SECRET?.trim() || "";
}

export function appOrigin(request) {
  const host = String(request?.headers?.get?.("host") || "");
  if (host.startsWith("127.0.0.1") || host.startsWith("localhost")) return `http://${host}`;
  return PUBLIC_ORIGIN;
}

export function redirectUri(request) {
  return `${appOrigin(request)}/api/auth/callback`;
}

export async function codeChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  let text = "";
  for (const byte of new Uint8Array(digest)) text += String.fromCharCode(byte);
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function authorizeUrl({ redirect, state, nonce, challenge }) {
  const params = new URLSearchParams({
    client_id: clientId(),
    response_type: "code",
    scope: "openid email profile",
    redirect_uri: redirect,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    hd: "marshallig.com",
    prompt: "select_account",
  });
  return `${AUTH_URL}?${params}`;
}

export async function exchangeCode({ code, redirect, verifier }) {
  const body = new URLSearchParams({
    code,
    client_id: clientId(),
    client_secret: clientSecret(),
    redirect_uri: redirect,
    grant_type: "authorization_code",
    code_verifier: verifier,
  });
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) return null;
  const json = await response.json().catch(() => null);
  if (!json || typeof json.id_token !== "string") return null;
  return json.id_token;
}

function b64urlToBytes(value) {
  const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
  const b64 = value.replaceAll("-", "+").replaceAll("_", "/") + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function googleKey(kid) {
  if (!certCache || Date.now() - certCache.at > 60 * 60 * 1000) {
    const response = await fetch(CERTS_URL);
    if (!response.ok) throw new Error("certs");
    const json = await response.json();
    const keys = new Map();
    for (const jwk of json.keys || []) {
      if (jwk.kty !== "RSA" || !jwk.kid) continue;
      keys.set(jwk.kid, await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      ));
    }
    certCache = { at: Date.now(), keys };
  }
  return certCache.keys.get(kid);
}

export async function verifyIdToken(idToken, { nonce }) {
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) return { ok: false, reason: "retry" };
  let header;
  let claims;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch {
    return { ok: false, reason: "retry" };
  }
  if (header.alg !== "RS256" || !header.kid) return { ok: false, reason: "retry" };
  let key;
  try {
    key = await googleKey(header.kid);
  } catch {
    return { ok: false, reason: "retry" };
  }
  if (!key) return { ok: false, reason: "retry" };
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), signed);
  if (!valid) return { ok: false, reason: "retry" };
  const now = Math.floor(Date.now() / 1000);
  if (!ISSUERS.has(claims.iss)) return { ok: false, reason: "retry" };
  const aud = claims.aud;
  const audienceOk = aud === clientId() || (Array.isArray(aud) && aud.includes(clientId()));
  if (!audienceOk) return { ok: false, reason: "retry" };
  if (typeof claims.exp !== "number" || claims.exp < now - 60) return { ok: false, reason: "retry" };
  if (claims.nonce !== nonce) return { ok: false, reason: "retry" };
  const account = officeAccount(claims);
  if (!account.ok) return account;
  return account;
}
