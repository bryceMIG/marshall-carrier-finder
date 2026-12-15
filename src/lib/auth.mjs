import { cookies } from "next/headers";
import {
  OAUTH_COOKIE,
  SESSION_COOKIE,
  issueOauth,
  issueSession,
  readCookie,
  readOauth,
  sessionSecret,
  viewerFromToken,
} from "./session.mjs";

export { safeBack, writeAllowed } from "./same-origin.mjs";
export { officeAccount } from "./gate.mjs";

export async function viewerFromRequest(request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  return viewerFromToken(token, await sessionSecret());
}

export async function currentGate() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value || "";
  if (!token) return { ok: false, reason: "signed_out" };
  const viewer = await viewerFromToken(token, await sessionSecret());
  if (!viewer) return { ok: false, reason: "signed_out" };
  return { ok: true, viewer };
}

export async function currentViewer() {
  const gate = await currentGate();
  return gate.ok ? gate.viewer : null;
}

export async function beginGoogle({ state, verifier, nonce, next }) {
  const secret = await sessionSecret();
  return issueOauth({ state, verifier, nonce, next }, secret);
}

export async function finishGoogle(request) {
  const secret = await sessionSecret();
  const pending = await readOauth(readCookie(request, OAUTH_COOKIE), secret);
  return { secret, pending };
}

export async function openSession(viewer) {
  return issueSession(viewer, await sessionSecret());
}
