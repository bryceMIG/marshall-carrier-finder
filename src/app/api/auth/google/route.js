import { appOrigin, authorizeUrl, codeChallenge, googleConfigured, redirectUri } from "../../../../lib/google.mjs";
import { beginGoogle } from "../../../../lib/auth.mjs";
import { nextPath, safeReturn } from "../../../../lib/gate.mjs";
import { oauthCookie, randomToken } from "../../../../lib/session.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request) {
  if (!googleConfigured()) {
    return new Response(null, {
      status: 303,
      headers: { location: `${appOrigin(request)}/?error=setup`, "cache-control": "private, no-store" },
    });
  }
  const next = nextPath(new URL(request.url).searchParams.get("next") || "/");
  const state = randomToken(24);
  const verifier = randomToken(32);
  const nonce = randomToken(24);
  const token = await beginGoogle({ state, verifier, nonce, next: safeReturn(next) });
  const challenge = await codeChallenge(verifier);
  const headers = new Headers({
    location: authorizeUrl({
      redirect: redirectUri(request),
      state,
      nonce,
      challenge,
    }),
    "cache-control": "private, no-store",
  });
  headers.append("set-cookie", oauthCookie(token, request));
  return new Response(null, { status: 303, headers });
}
