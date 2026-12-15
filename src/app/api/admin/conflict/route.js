import { guardWrite, finish } from "../../../../lib/http.mjs";
import { setConflictStatus } from "../../../../lib/mutations.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  const gate = await guardWrite(request);
  if (gate.response) return gate.response;
  const form = await request.formData();
  const result = await setConflictStatus(gate.viewer, form.get("id"), form.get("status"));
  return finish(request, result);
}
