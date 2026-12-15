import { cookies } from "next/headers";
import { SESSION_COOKIE, issueSession, readCookie, sessionSecret, viewerFromToken } from "./session.mjs";

export { safeBack, writeAllowed } from "./same-origin.mjs";

const PUBLIC_VIEWER = {
  role: "public",
  name: "",
  email: "",
  sub: "",
  stage: "production",
  simulated: false,
};

export async function viewerFromRequest(request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  return viewerFromToken(token, await sessionSecret());
}

export async function currentViewer() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value || "";
  if (!token) return PUBLIC_VIEWER;
  return (await viewerFromToken(token, await sessionSecret())) || PUBLIC_VIEWER;
}

export async function openSession(name) {
  return issueSession(name, await sessionSecret());
}
