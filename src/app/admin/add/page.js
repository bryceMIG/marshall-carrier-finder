import { STRINGS } from "../../../lib/copy.mjs";
import { currentViewer } from "../../../lib/auth.mjs";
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
  secret: STRINGS.addSecret,
  read: STRINGS.addReadFail,
  admin: STRINGS.adminOnly,
  approved: STRINGS.addAlready,
  missing: STRINGS.addMissing,
};

export default async function AddGuidePage({ searchParams }) {
  const viewer = await currentViewer();
  if (!viewer) return null;
  if (viewer.role !== "admin") return <p className="note">{STRINGS.adminOnly}</p>;
  const sp = await searchParams;
  const guideId = Number(sp.guide || 0);
  const carriers = await sql(
    "select id, name from carriers where excluded = false and active = true order by name",
  );
  return (
    <>
      <h2>{STRINGS.addGuide}</h2>
      <p>{STRINGS.addLead}</p>
      {ERRORS[sp.error] ? <p className="note">{ERRORS[sp.error]}</p> : null}
      <form className="stack" action="/api/admin/guide-add" method="post" encType="multipart/form-data">
        <h3>{STRINGS.addStep1}</h3>
        <label>
          Company
          <select name="carrierId" defaultValue="">
            <option value="">Pick one</option>
            {carriers.map((carrier) => (
              <option key={carrier.id} value={carrier.id}>{carrier.name}</option>
            ))}
          </select>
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
    `select g.id, g.plain_title, g.version_date, g.sender, g.added_by, g.approved_by, g.approved_at, c.name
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
