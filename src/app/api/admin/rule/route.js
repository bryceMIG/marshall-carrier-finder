import { guardWrite, finish } from "../../../../lib/http.mjs";
import { updateRule } from "../../../../lib/mutations.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  const gate = await guardWrite(request);
  if (gate.response) return gate.response;
  const form = await request.formData();
  const result = await updateRule(gate.viewer, String(form.get("id") || ""), {
    text: form.get("text"),
    status: form.get("status"),
    confidence: form.get("confidence"),
  });
  return finish(request, result);
}
