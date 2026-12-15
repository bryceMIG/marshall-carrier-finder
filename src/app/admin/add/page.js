import { LINE_CHOICES, MORE_LINES, STRINGS } from "../../../lib/copy.mjs";
import { currentViewer } from "../../../lib/auth.mjs";
import AdminLogin from "../../../components/AdminLogin.js";
import { sql } from "../../../lib/db.mjs";
import { pairWithCurrent } from "../../../lib/intake.mjs";
import { asObj, plainDate, scrubText } from "../../../lib/format.mjs";

export const dynamic = "force-dynamic";

const ERRORS = {
  big: STRINGS.addTooBig,
  date: STRINGS.addNeedDate,
  carrier: STRINGS.addNeedCarrier,
  file: STRINGS.addNeedFile,
  sender: STRINGS.addNeedSender,
  name: STRINGS.addNeedName,
  lines: STRINGS.addNeedLines,
  hidden: STRINGS.addHidden,
  secret: STRINGS.addSecret,
  read: STRINGS.addReadFail,
  admin: STRINGS.adminOnly,
  approved: STRINGS.addAlready,
  missing: STRINGS.addMissing,
};

export default async function AddGuidePage({ searchParams }) {
  const viewer = await currentViewer();
  const sp = await searchParams;
  if (viewer.role !== "admin") return <AdminLogin error="" />;
  const guideId = Number(sp.guide || 0);
  const carriers = await sql(
    "select id, name, active from carriers where excluded = false order by name",
  );
  const named = carriers.find((carrier) => carrier.name === String(sp.match || ""));
  const lineChoices = [...LINE_CHOICES, ...MORE_LINES];
  return (
    <>
      <h2>{STRINGS.addGuide}</h2>
      <p>{STRINGS.addLead}</p>
      {sp.error === "dup" ? (
        <p className="note">{STRINGS.addDupBefore} {named ? named.name : "one we have"}. {STRINGS.addDupAfter}</p>
      ) : null}
      {sp.error !== "dup" && ERRORS[sp.error] ? <p className="note">{ERRORS[sp.error]}</p> : null}
      <form className="stack" action="/api/admin/guide-add" method="post" encType="multipart/form-data">
        <h3>{STRINGS.addStep1}</h3>
        <label>
          Company
          <select name="carrierId" defaultValue="">
            <option value="">Pick one</option>
            <option value="new">{STRINGS.addNewCarrier}</option>
            {carriers.map((carrier) => (
              <option key={carrier.id} value={carrier.id}>
                {carrier.name}{carrier.active ? "" : " (not in search yet)"}
              </option>
            ))}
          </select>
        </label>
        <p className="help">{STRINGS.addNewHelp}</p>
        <label>
          {STRINGS.addNewName}
          <input name="newName" />
        </label>
        <fieldset className="stack">
          <legend>{STRINGS.addNewLines}</legend>
          <div className="choices">
            {lineChoices.map((line) => (
              <label className="choice" key={line.id}>
                <input type="checkbox" name="lines" value={line.id} />
                <span>{line.label}</span>
                <small>{line.help}</small>
              </label>
            ))}
          </div>
        </fieldset>
        <label>
          {STRINGS.addNewNote}
          <textarea name="note" />
        </label>
        <h3>{STRINGS.addStep2}</h3>
        <label>
          {STRINGS.addPdf}
          <input type="file" name="file" accept="application/pdf,.pdf" />
        </label>
        <p className="help">{STRINGS.addOr}</p>
        <label>
          {STRINGS.addSender}
          <input name="sender" />
        </label>
        <label>
          {STRINGS.addSubject}
          <input name="subject" />
        </label>
        <label>
          {STRINGS.addEmailBody}
          <textarea name="body" />
        </label>
        <h3>{STRINGS.addStep3}</h3>
        <label>
          Date
          <input name="date" type="date" />
        </label>
        <button type="submit">{STRINGS.addRead}</button>
      </form>
      {guideId ? <Review guideId={guideId} /> : null}
    </>
  );
}

async function Review({ guideId }) {
  const guides = await sql(
    `select g.id, g.plain_title, g.version_date, g.sender, g.added_by, g.approved_by, g.approved_at, c.name, c.active, c.notes
     from guides g join carriers c on c.id = g.carrier_id
     where g.id = $1 and c.excluded = false`,
    [guideId],
  );
  const guide = guides[0];
  if (!guide) return <p className="note">{STRINGS.addMissing}</p>;
  const drafts = await sql("select * from rules where guide_id = $1 order by page, id", [guideId]);
  const current = await sql(
    "select * from rules where carrier_id = (select carrier_id from guides where id = $1) and status = 'live' and (guide_id is null or guide_id <> $1)",
    [guideId],
  );
  const ready = drafts.map((rule) => ({ ...rule, conditions: asObj(rule.conditions) }));
  const live = current.map((rule) => ({ ...rule, conditions: asObj(rule.conditions) }));
  const pairs = pairWithCurrent(ready, live);
  return (
    <section>
      <h3>{guide.name}</h3>
      <p>{guide.plain_title}{guide.version_date ? `, ${plainDate(guide.version_date)}` : ""}.</p>
      {guide.sender ? <p>Email from {scrubText(guide.sender)}.</p> : null}
      {!guide.active && guide.notes ? <p>{scrubText(guide.notes)}</p> : null}
      {!guide.active ? <p className="note">{STRINGS.addNotLive}</p> : null}
      <p>{STRINGS.addWho} {guide.added_by}.</p>
      {guide.approved_by ? (
        <p className="note">{STRINGS.addApproved} {STRINGS.addOkBy} {guide.approved_by}.</p>
      ) : (
        <p className="note">{STRINGS.addDraftNote}</p>
      )}
      {!drafts.length ? <p>{STRINGS.addEmpty}</p> : null}
      <div className="admin-list">
        {pairs.map((pair) => (
          <article className="card" key={pair.draft.id}>
            <div className="compare">
              <div>
                <h4>{STRINGS.addOld}</h4>
                {pair.old ? <p>{scrubText(pair.old.text)}</p> : <p>{STRINGS.addNoOld}</p>}
                {pair.old ? (
                  <p className="cite">
                    {plainDate(pair.old.source_date)}
                    {pair.old.page ? `, page ${pair.old.page}` : ""}.
                  </p>
                ) : null}
              </div>
              <div>
                <h4>{STRINGS.addNew}</h4>
                <p>{scrubText(pair.draft.text)}</p>
                <p className="cite">
                  {plainDate(pair.draft.source_date)}
                  {pair.draft.page ? `, page ${pair.draft.page}` : ""}.
                </p>
                {pair.draft.quote ? <p className="cite">Quote: {scrubText(pair.draft.quote)}</p> : null}
              </div>
            </div>
          </article>
        ))}
      </div>
      {!guide.approved_by && drafts.some((rule) => rule.status === "draft") ? (
        <form action="/api/admin/guide-approve" method="post">
          <input type="hidden" name="id" value={guide.id} />
          <button type="submit">{STRINGS.addApprove}</button>
        </form>
      ) : null}
    </section>
  );
}
