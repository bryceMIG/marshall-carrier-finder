import { answerQuestion, logQuestion } from "./engine.mjs";
import { shouldRecordQuestion } from "./ask-log.mjs";
import { writeAllowed } from "./same-origin.mjs";

/** Records a question only for an allowed POST. A GET link never reaches this. */
export async function saveQuestionPost(request, viewer) {
  if (request.method !== "POST" || !writeAllowed(request)) {
    return new Response("Bad request", { status: 400, headers: { "cache-control": "private, no-store" } });
  }
  const form = await request.formData();
  const back = form.get("back") === "/ask" ? "/ask" : "/";
  const fields = {};
  for (const [key, value] of form.entries()) {
    if (typeof value !== "string" || key === "back" || key === "log") continue;
    fields[key] = value;
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (String(value).trim()) params.append(key, value);
  }
  const question = String(fields.q || "");
  if (shouldRecordQuestion(back, question, fields)) {
    const answer = await answerQuestion(question);
    const logId = await logQuestion(viewer, question, answer.text);
    if (logId) params.set("log", String(logId));
  }
  const target = params.toString() ? `${back}?${params}` : back;
  return Response.redirect(new URL(target, request.url), 303);
}
