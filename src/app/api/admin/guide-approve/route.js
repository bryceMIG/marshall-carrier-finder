import { guardWrite } from "../../../../lib/http.mjs";
import { approveGuide } from "../../../../lib/mutations.mjs";
import { STRINGS } from "../../../../lib/copy.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  const gate = await guardWrite(request);
  if (gate.response) return gate.response;
  if (gate.viewer.role !== "admin") {
    return new Response(STRINGS.adminOnly, { status: 403, headers: { "cache-control": "private, no-store" } });
  }
  const form = await request.formData();
  const result = await approveGuide(gate.viewer, form.get("id"));
  if (result?.preview) {
    return new Response(`<!doctype html><meta charset="utf-8"><title>${STRINGS.previewSave}</title><p>${STRINGS.previewSave}</p>`, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" },
    });
  }
  if (!result?.ok) {
    const code = ["admin", "approved", "missing"].includes(result?.error) ? result.error : "missing";
    return Response.redirect(new URL(`/admin/add?error=${code}`, request.url), 303);
  }
  return Response.redirect(new URL(`/admin/add?guide=${result.guideId}`, request.url), 303);
}
