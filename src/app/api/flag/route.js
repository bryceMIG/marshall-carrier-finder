import { guardWrite, finish } from "../../../lib/http.mjs";
import { saveFlag } from "../../../lib/mutations.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  const gate = await guardWrite(request);
  if (gate.response) return gate.response;
  const form = await request.formData();
  const result = await saveFlag(gate.viewer, {
    targetType: form.get("targetType"),
    targetId: form.get("targetId"),
    note: form.get("note"),
  });
  return finish(request, result);
}
