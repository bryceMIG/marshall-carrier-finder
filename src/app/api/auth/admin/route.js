import { openSession, writeAllowed } from "../../../../lib/auth.mjs";
import {
  adminPasswordReady,
  canonicalAdminName,
  clearFailures,
  isLocked,
  loginBucket,
  passwordMatches,
  recordFailure,
} from "../../../../lib/admin-login.mjs";
import { LOGIN_COOKIE, loginAttemptCookie, readCookie, sessionCookie } from "../../../../lib/session.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function go(path, cookies) {
  const headers = new Headers({ location: path, "cache-control": "private, no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

export async function POST(request) {
  if (!writeAllowed(request)) {
    return new Response("Bad request", { status: 400, headers: { "cache-control": "private, no-store" } });
  }
  const bucket = loginBucket(readCookie(request, LOGIN_COOKIE));
  const limitCookie = bucket.minted ? [loginAttemptCookie(bucket.key, request)] : [];
  const key = bucket.key;
  if (await isLocked(key)) return go("/admin?error=lock", limitCookie);
  const form = await request.formData();
  const name = canonicalAdminName(form.get("name"));
  if (!name) return go("/admin?error=name", limitCookie);
  if (!adminPasswordReady()) return go("/admin?error=setup", limitCookie);
  if (!passwordMatches(String(form.get("password") || ""))) {
    const locked = await recordFailure(key);
    return go(locked ? "/admin?error=lock" : "/admin?error=bad", limitCookie);
  }
  await clearFailures(key);
  return go("/admin", [...limitCookie, sessionCookie(await openSession(name), request)]);
}
