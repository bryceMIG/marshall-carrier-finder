import { viewerFromRequest, safeBack, writeAllowed } from "./auth.mjs";
import { STRINGS } from "./copy.mjs";

function adminOnly() {
  return new Response(`<!doctype html><meta charset="utf-8"><title>${STRINGS.adminTitle}</title><p><a href="/admin">${STRINGS.adminTitle}</a></p>`, {
    status: 403,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" },
  });
}

export async function guardWrite(request) {
  const viewer = await viewerFromRequest(request);
  if (!viewer || viewer.role !== "admin") return { response: adminOnly() };
  if (!writeAllowed(request)) {
    return { response: new Response("Bad request", { status: 400, headers: { "cache-control": "private, no-store" } }) };
  }
  return { viewer };
}

export async function guardRead(request) {
  const viewer = await viewerFromRequest(request);
  if (!viewer || viewer.role !== "admin") return { response: adminOnly() };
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
