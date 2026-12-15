import { saveQuestionPost } from "../../../lib/question-post.mjs";
import { guardWrite } from "../../../lib/http.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  const gate = await guardWrite(request);
  if (gate.response) return gate.response;
  return saveQuestionPost(request, gate.viewer);
}
