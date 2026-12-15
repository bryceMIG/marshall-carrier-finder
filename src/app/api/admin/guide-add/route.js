import { guardWrite } from "../../../../lib/http.mjs";
import { addGuide } from "../../../../lib/mutations.mjs";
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
  const file = form.get("file");
  let fileBytes = null;
  let fileName = "";
  if (file && typeof file === "object" && typeof file.arrayBuffer === "function" && file.size > 0) {
    if (file.size > 8 * 1024 * 1024) {
      return Response.redirect(new URL("/admin/add?error=big", request.url), 303);
    }
    fileBytes = new Uint8Array(await file.arrayBuffer());
    fileName = file.name || "guide.pdf";
  }
  const result = await addGuide(gate.viewer, {
    carrierId: form.get("carrierId"),
    date: form.get("date"),
    sender: form.get("sender"),
    subject: form.get("subject"),
    body: form.get("body"),
    fileName,
    fileBytes,
    newCarrier: {
      name: form.get("newName"),
      note: form.get("note"),
      lines: form.getAll("lines"),
    },
  });
  if (result?.preview) {
    return new Response(`<!doctype html><meta charset="utf-8"><title>${STRINGS.previewSave}</title><p>${STRINGS.previewSave}</p>`, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" },
    });
  }
  if (!result?.ok) {
    const code = ["big", "date", "carrier", "file", "sender", "secret", "read", "admin", "name", "lines", "hidden", "dup"].includes(result?.error) ? result.error : "file";
    const url = new URL(`/admin/add?error=${code}`, request.url);
    if (code === "dup" && result.match && !/\bcitizens?\b/i.test(result.match)) url.searchParams.set("match", result.match);
    return Response.redirect(url, 303);
  }
  return Response.redirect(new URL(`/admin/add?guide=${result.guideId}`, request.url), 303);
}
