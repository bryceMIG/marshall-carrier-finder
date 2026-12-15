import { writeAllowed } from "../../../../lib/auth.mjs";
import { clearSessionCookie, publicOrigin } from "../../../../lib/session.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  if (!writeAllowed(request)) {
    return new Response("Bad request", { status: 400, headers: { "cache-control": "private, no-store" } });
  }
  const headers = new Headers({
    location: `${publicOrigin(request)}/`,
    "cache-control": "private, no-store",
  });
  headers.append("set-cookie", clearSessionCookie(request));
  return new Response(null, { status: 303, headers });
}
