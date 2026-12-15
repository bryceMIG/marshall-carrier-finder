import { guardWrite, finish } from "../../../../lib/http.mjs";
import { updateGuideLink } from "../../../../lib/mutations.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  const gate = await guardWrite(request);
  if (gate.response) return gate.response;
  const form = await request.formData();
  const result = await updateGuideLink(gate.viewer, form.get("id"), form.get("link"));
  return finish(request, result);
}
