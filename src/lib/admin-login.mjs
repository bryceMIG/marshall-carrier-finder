import { createHash, timingSafeEqual } from "node:crypto";
import { sql } from "./db.mjs";

const NAMES = { bryce: "Bryce", jay: "Jay", dan: "Dan" };
const FAIL_LIMIT = 5;
const LOCK_MS = 15 * 60 * 1000;

export function canonicalAdminName(value) {
  return NAMES[String(value || "").trim().toLowerCase()] || "";
}

export function adminPasswordReady() {
  return Boolean(String(process.env.ADMIN_PASSWORD || ""));
}

export function passwordMatches(given) {
  const expected = String(process.env.ADMIN_PASSWORD || "");
  if (!expected) return false;
  const left = createHash("sha256").update(String(given), "utf8").digest();
  const right = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(left, right);
}

const LOGIN_KEY = /^[A-Za-z0-9_-]{20,80}$/;

/** Rate-limit key is a random cookie we set, never an address from the request. */
export function loginBucket(cookieValue) {
  if (LOGIN_KEY.test(String(cookieValue || ""))) return { key: cookieValue, minted: false };
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  const key = btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  return { key, minted: true };
}

export function nextLimit(row, now = Date.now()) {
  const lockUntil = row?.lockUntil ? new Date(row.lockUntil).getTime() : 0;
  const fails = Number(row?.fails || 0);
  if (lockUntil > now) return { fails, lockUntil, locked: true };
  const next = fails + 1;
  if (next >= FAIL_LIMIT) return { fails: 0, lockUntil: now + LOCK_MS, locked: true };
  return { fails: next, lockUntil: 0, locked: false };
}

export async function isLocked(key) {
  const rows = await sql(
    "select lock_until from login_limits where client_key = $1 and lock_until > now()",
    [key],
  );
  return rows.length > 0;
}

export async function recordFailure(key) {
  const rows = await sql(
    `insert into login_limits (client_key, fails, lock_until)
     values ($1, 1, null)
     on conflict (client_key) do update set
       fails = case
         when login_limits.lock_until > now() then login_limits.fails
         when login_limits.fails >= 4 then 0
         else login_limits.fails + 1
       end,
       lock_until = case
         when login_limits.lock_until > now() then login_limits.lock_until
         when login_limits.fails >= 4 then now() + interval '15 minutes'
         else null
       end
     returning lock_until`,
    [key],
  );
  return Boolean(rows[0]?.lock_until && new Date(rows[0].lock_until).getTime() > Date.now());
}

export async function clearFailures(key) {
  await sql("delete from login_limits where client_key = $1", [key]);
}
