import { viewerFromRequest, safeBack, writeAllowed } from "./auth.mjs";
import { googleConfigured } from "./google.mjs";
import { staffResponse } from "./gate.mjs";
import { STRINGS } from "./copy.mjs";

export async function guardWrite(request) {
  const viewer = await viewerFromRequest(request);
  if (!viewer) return { response: staffResponse({ ok: false, reason: "signed_out" }, request, googleConfigured()) };
  if (!writeAllowed(request)) {
    return { response: new Response("Bad request", { status: 400, headers: { "cache-control": "private, no-store" } }) };
  }
  return { viewer };
}

export async function guardRead(request) {
  const viewer = await viewerFromRequest(request);
  if (!viewer) return { response: staffResponse({ ok: false, reason: "signed_out" }, request, googleConfigured()) };
  return { viewer };
}

export function finish(request, result) {
  if (result?.preview) {
    return new Response(`<!doctype html><meta charset="utf-8"><title>${STRINGS.previewSave}</title><p>${STRINGS.previewSave}</p>`, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" },
    });
  }
  return Response.redirect(new URL(safeBack(request), request.url), 303);
}
