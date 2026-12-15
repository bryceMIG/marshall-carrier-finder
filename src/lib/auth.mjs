import { headers } from "next/headers";
import { getIdentity } from "../../cursor/identity.js";
import { gateDecision } from "./gate.mjs";

export async function currentViewer() {
  const identity = await getIdentity(await headers());
  const gate = gateDecision(identity);
  return gate.ok ? gate.viewer : null;
}

export function writeAllowed(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return true;
  if (site) return false;
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;
  const host = request.headers.get("host") || "";
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function safeBack(request) {
  const ref = request.headers.get("referer") || "";
  const host = request.headers.get("host") || "";
  try {
    const url = new URL(ref);
    if (url.host === host) return url.pathname + url.search;
  } catch {
    return "/";
  }
  return "/";
}
