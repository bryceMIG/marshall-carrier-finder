import { STRINGS } from "../../lib/copy.mjs";
import { currentViewer } from "../../lib/auth.mjs";
import { answerQuestion, logQuestion } from "../../lib/engine.mjs";
import Results from "../../components/Results.js";

export const dynamic = "force-dynamic";

export default async function AskPage({ searchParams }) {
  const viewer = await currentViewer();
  if (!viewer) return null;
  const sp = await searchParams;
  const question = Array.isArray(sp.q) ? sp.q[0] : sp.q || "";
  let answer = null;
  let logId = null;
  if (question.trim()) {
    answer = await answerQuestion(question);
    logId = await logQuestion(viewer, question, answer.text);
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
      {answer && cards > 0 ? <Results groups={answer.groups} banner={answer.banner} /> : null}
      {logId ? (
        <form action="/api/helpful" method="post" className="row">
          <input type="hidden" name="id" value={logId} />
          <button type="submit" name="helpful" value="yes">{STRINGS.helped}</button>
          <button type="submit" name="helpful" value="no">{STRINGS.notHelped}</button>
        </form>
      ) : null}
    </>
  );
}
