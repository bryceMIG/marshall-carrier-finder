import { finishGoogle, openSession } from "../../../../lib/auth.mjs";
import { appOrigin, exchangeCode, googleConfigured, redirectUri, verifyIdToken } from "../../../../lib/google.mjs";
import { safeReturn } from "../../../../lib/gate.mjs";
import { clearOauthCookie, sessionCookie } from "../../../../lib/session.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function done(request, path, extraCookies = []) {
  const headers = new Headers({
    location: `${appOrigin(request)}${path}`,
    "cache-control": "private, no-store",
  });
  headers.append("set-cookie", clearOauthCookie(request));
  for (const cookie of extraCookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

export async function GET(request) {
  if (!googleConfigured()) return done(request, "/?error=setup");
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const { pending } = await finishGoogle(request);
  if (!pending || pending.state !== state || !code) return done(request, "/?error=retry");
  const idToken = await exchangeCode({ code, redirect: redirectUri(request), verifier: pending.verifier });
  if (!idToken) return done(request, "/?error=retry");
  const account = await verifyIdToken(idToken, { nonce: pending.nonce });
  if (!account.ok) {
    const reason = account.reason === "domain" || account.reason === "unverified" ? account.reason : "retry";
    return done(request, `/?error=${reason}`);
  }
  return done(request, safeReturn(pending.next || "/"), [
    sessionCookie(await openSession(account.viewer), request),
  ]);
}
