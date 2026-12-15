import { writeAllowed } from "../../../../lib/auth.mjs";
import { appOrigin } from "../../../../lib/google.mjs";
import { clearOauthCookie, clearSessionCookie } from "../../../../lib/session.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  if (!writeAllowed(request)) {
    return new Response("Bad request", { status: 400, headers: { "cache-control": "private, no-store" } });
  }
  const headers = new Headers({
    location: `${appOrigin(request)}/`,
    "cache-control": "private, no-store",
  });
  headers.append("set-cookie", clearSessionCookie(request));
  headers.append("set-cookie", clearOauthCookie(request));
  return new Response(null, { status: 303, headers });
}
