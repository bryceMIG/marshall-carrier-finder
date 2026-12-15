import { writeAllowed } from "../../../../lib/auth.mjs";
import { openSession } from "../../../../lib/auth.mjs";
import {
  adminPasswordReady,
  canonicalAdminName,
  clientKey,
  isLocked,
  noteFailure,
  noteSuccess,
  passwordMatches,
} from "../../../../lib/admin-login.mjs";
import { publicOrigin, sessionCookie } from "../../../../lib/session.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function go(request, path) {
  return new Response(null, {
    status: 303,
    headers: { location: `${publicOrigin(request)}${path}`, "cache-control": "private, no-store" },
  });
}

export async function POST(request) {
  if (!writeAllowed(request)) {
    return new Response("Bad request", { status: 400, headers: { "cache-control": "private, no-store" } });
  }
  const key = clientKey(request);
  if (isLocked(key) || isLocked("all")) return go(request, "/admin?error=lock");
  const form = await request.formData();
  const name = canonicalAdminName(form.get("name"));
  if (!name) return go(request, "/admin?error=name");
  if (!adminPasswordReady()) return go(request, "/admin?error=setup");
  if (!passwordMatches(String(form.get("password") || ""))) {
    noteFailure(key);
    noteFailure("all");
    return go(request, isLocked(key) || isLocked("all") ? "/admin?error=lock" : "/admin?error=bad");
  }
  noteSuccess(key);
  noteSuccess("all");
  const headers = new Headers({
    location: `${publicOrigin(request)}/admin`,
    "cache-control": "private, no-store",
  });
  headers.append("set-cookie", sessionCookie(await openSession(name), request));
  return new Response(null, { status: 303, headers });
}
