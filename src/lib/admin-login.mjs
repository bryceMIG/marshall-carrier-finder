import { createHash, timingSafeEqual } from "node:crypto";

const NAMES = { bryce: "Bryce", jay: "Jay", dan: "Dan" };
const FAIL_LIMIT = 5;
const LOCK_MS = 15 * 60 * 1000;
const buckets = new Map();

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

export function clientKey(request) {
  const forwarded = request?.headers?.get?.("x-forwarded-for") || "";
  const ip = forwarded.split(",")[0].trim().slice(0, 80);
  return ip || "local";
}

export function isLocked(key, now = Date.now()) {
  const row = buckets.get(key);
  return Boolean(row && row.lockUntil > now);
}

export function noteFailure(key, now = Date.now()) {
  const row = buckets.get(key) || { fails: 0, lockUntil: 0 };
  if (row.lockUntil > now) return true;
  row.fails += 1;
  if (row.fails >= FAIL_LIMIT) {
    row.lockUntil = now + LOCK_MS;
    row.fails = 0;
  }
  buckets.set(key, row);
  return row.lockUntil > now;
}

export function noteSuccess(key) {
  buckets.delete(key);
}

export function resetLoginLimits() {
  buckets.clear();
}
