import { getIdentity } from "../../cursor/identity.js";
import { gateDecision, staffResponse } from "./gate.mjs";
import { safeBack, writeAllowed } from "./auth.mjs";
import { STRINGS } from "./copy.mjs";

export async function guardWrite(request) {
  const identity = await getIdentity(request);
  const gate = gateDecision(identity);
  if (!gate.ok) return { response: staffResponse(gate, request) };
  if (!writeAllowed(request)) {
    return { response: new Response("Bad request", { status: 400, headers: { "cache-control": "private, no-store" } }) };
  }
  return { viewer: gate.viewer };
}

export async function guardRead(request) {
  const identity = await getIdentity(request);
  const gate = gateDecision(identity);
  if (!gate.ok) return { response: staffResponse(gate, request) };
  return { viewer: gate.viewer };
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
