import { guardWrite, finish } from "../../../../lib/http.mjs";
import { setCarrierActive } from "../../../../lib/mutations.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  const gate = await guardWrite(request);
  if (gate.response) return gate.response;
  const form = await request.formData();
  const result = await setCarrierActive(gate.viewer, form.get("id"), form.get("active"));
  return finish(request, result);
}
