import { STRINGS } from "../../lib/copy.mjs";
import { currentViewer } from "../../lib/auth.mjs";
import { answerQuestion } from "../../lib/engine.mjs";
import { forVisitor } from "../../lib/public-view.mjs";
import Results from "../../components/Results.js";

export const dynamic = "force-dynamic";

export default async function AskPage({ searchParams }) {
  const viewer = await currentViewer();
  const sp = await searchParams;
  const question = Array.isArray(sp.q) ? sp.q[0] : sp.q || "";
  let answer = null;
  if (question.trim()) {
    const raw = await answerQuestion(question, { liveOnly: viewer.role !== "admin" });
    answer = viewer.role === "admin" ? raw : forVisitor(raw);
  }
  const cards = answer ? answer.groups.yes.length + answer.groups.maybe.length + answer.groups.no.length : 0;
  return (
    <>
      <h2 id="ask-heading">{STRINGS.askLabel}</h2>
      <form className="stack" method="get">
        <label>
          <span className="help">{STRINGS.factsExample}</span>
          <span className="help">{STRINGS.askShort}</span>
          <textarea name="q" defaultValue={question} placeholder={STRINGS.askEmpty} aria-labelledby="ask-heading" />
        </label>
        <button type="submit">{STRINGS.askButton}</button>
      </form>
      {!answer ? <p className="note">{STRINGS.askEmpty}</p> : null}
      {answer?.fallback || answer?.direct || cards === 0 ? (
        <p className="card">{answer?.text}</p>
      ) : null}
      {answer && cards > 0 ? <Results groups={answer.groups} banner={answer.banner} canFlag={viewer.role === "admin"} /> : null}
    </>
  );
}
