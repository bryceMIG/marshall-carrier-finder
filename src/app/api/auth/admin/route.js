import { openSession, writeAllowed } from "../../../../lib/auth.mjs";
import {
  adminPasswordReady,
  canonicalAdminName,
  clearFailures,
  clientKey,
  isLocked,
  passwordMatches,
  recordFailure,
} from "../../../../lib/admin-login.mjs";
import { sessionCookie } from "../../../../lib/session.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function go(path, cookie) {
  const headers = new Headers({ location: path, "cache-control": "private, no-store" });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

export async function POST(request) {
  if (!writeAllowed(request)) {
    return new Response("Bad request", { status: 400, headers: { "cache-control": "private, no-store" } });
  }
  const key = clientKey(request);
  if (await isLocked(key)) return go("/admin?error=lock");
  const form = await request.formData();
  const name = canonicalAdminName(form.get("name"));
  if (!name) return go("/admin?error=name");
  if (!adminPasswordReady()) return go("/admin?error=setup");
  if (!passwordMatches(String(form.get("password") || ""))) {
    const locked = await recordFailure(key);
    return go(locked ? "/admin?error=lock" : "/admin?error=bad");
  }
  await clearFailures(key);
  return go("/admin", sessionCookie(await openSession(name), request));
}
