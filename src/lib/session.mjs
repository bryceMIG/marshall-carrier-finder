import { sql } from "./db.mjs";
import { ADMINS } from "./gate.mjs";

export const SESSION_COOKIE = "mcf_session";
export const OAUTH_COOKIE = "mcf_oauth";
const SESSION_SECONDS = 60 * 60 * 12;
const OAUTH_SECONDS = 60 * 10;

const encoder = new TextEncoder();
let cachedSecret;

function bytesToBase64Url(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlToBytes(value) {
  const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
  const b64 = value.replaceAll("-", "+").replaceAll("_", "/") + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomToken(size = 32) {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function signPayload(payload, secret) {
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(body)));
  return `${body}.${bytesToBase64Url(sig)}`;
}

async function readPayload(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 2 || parts[0].length > 2000 || parts[1].length > 2000) return null;
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), base64UrlToBytes(parts[1]), encoder.encode(parts[0]));
  if (!valid) return null;
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
  } catch {
    return null;
  }
}

export async function sessionSecret() {
  if (cachedSecret) return cachedSecret;
  const rows = await sql("select v from app_kv where k = $1", ["session_key"]);
  if (rows[0]?.v) {
    cachedSecret = rows[0].v;
    return cachedSecret;
  }
  const created = randomToken(32);
  await sql("insert into app_kv (k, v) values ($1, $2) on conflict (k) do nothing", ["session_key", created]);
  const again = await sql("select v from app_kv where k = $1", ["session_key"]);
  cachedSecret = again[0]?.v || created;
  return cachedSecret;
}

export function cookieSecure(request) {
  const host = String(request?.headers?.get?.("host") || "").split(":")[0];
  return host !== "localhost" && host !== "127.0.0.1";
}

function cookiePair(name, value, { maxAge, path, secure }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "HttpOnly",
    "SameSite=Lax",
    `Path=${path}`,
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function sessionCookie(token, request) {
  return cookiePair(SESSION_COOKIE, token, { maxAge: SESSION_SECONDS, path: "/", secure: cookieSecure(request) });
}

export function clearSessionCookie(request) {
  return cookiePair(SESSION_COOKIE, "", { maxAge: 0, path: "/", secure: cookieSecure(request) });
}

export function oauthCookie(token, request) {
  return cookiePair(OAUTH_COOKIE, token, { maxAge: OAUTH_SECONDS, path: "/api/auth/callback", secure: cookieSecure(request) });
}

export function clearOauthCookie(request) {
  return cookiePair(OAUTH_COOKIE, "", { maxAge: 0, path: "/api/auth/callback", secure: cookieSecure(request) });
}

export function readCookie(request, name) {
  const header = request?.headers?.get?.("cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      return "";
    }
  }
  return "";
}

function marshallEmail(email) {
  return /^[^@\s]+@marshallig\.com$/.test(String(email || ""));
}

export async function issueSession(viewer, secret) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  return signPayload({ email: viewer.email, name: viewer.name || "Agent", exp }, secret);
}

export async function viewerFromToken(token, secret) {
  const payload = await readPayload(token, secret);
  if (!payload) return null;
  if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
  const email = String(payload.email || "").trim().toLowerCase();
  if (!marshallEmail(email)) return null;
  return {
    email,
    role: ADMINS.has(email) ? "admin" : "agent",
    name: String(payload.name || "Agent").slice(0, 80),
    sub: "",
    stage: "production",
    simulated: false,
  };
}

export async function issueOauth(data, secret) {
  const exp = Math.floor(Date.now() / 1000) + OAUTH_SECONDS;
  return signPayload({ ...data, exp }, secret);
}

export async function readOauth(token, secret) {
  const payload = await readPayload(token, secret);
  if (!payload || typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
  if (!payload.state || !payload.verifier || !payload.nonce) return null;
  return payload;
}
