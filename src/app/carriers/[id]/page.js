import { notFound } from "next/navigation";
import { STRINGS } from "../../../lib/copy.mjs";
import { currentViewer } from "../../../lib/auth.mjs";
import { getCarrier } from "../../../lib/engine.mjs";
import { confidenceWords, plainDate, safeHref } from "../../../lib/format.mjs";

export const dynamic = "force-dynamic";

export default async function CarrierPage({ params }) {
  const viewer = await currentViewer();
  if (viewer.role !== "admin") notFound();
  const { id } = await params;
  const carrier = await getCarrier(id, { includeInactive: true });
  if (!carrier) notFound();
  const live = carrier.rules.filter((r) => r.status === "live");
  const draft = carrier.rules.filter((r) => r.status !== "live" && r.sourceKind !== "logins_sheet");
  return (
    <>
      <h2>{carrier.name}</h2>
      {carrier.active === false ? <p className="note">{STRINGS.hiddenCarrier}</p> : null}
      <form action="/api/admin/carrier" method="post">
        <input type="hidden" name="id" value={carrier.id} />
        <input type="hidden" name="active" value={carrier.active === false ? "true" : "false"} />
        <button type="submit">{carrier.active === false ? STRINGS.showCarrier : STRINGS.hideCarrier}</button>
      </form>
      <p>{carrier.notes}</p>
      {carrier.portalUrl && safeHref(carrier.portalUrl) ? (
        <p><a href={safeHref(carrier.portalUrl)}>Open the company site</a></p>
      ) : null}
      {carrier.submissionEmail ? <p>Send the file to {carrier.submissionEmail}.</p> : null}
      {carrier.conflict ? <p className="note">{STRINGS.conflictNote}</p> : null}
      <h3>Guides</h3>
      {!carrier.guides.length ? <p>No guide is in the library.</p> : null}
      <ul>
        {carrier.guides.map((guide) => (
          <li key={guide.id}>
            <a href={`/guides/${guide.id}`}>{guide.plainTitle}</a>
            {guide.date ? `, ${plainDate(guide.date)}` : ""}. {guide.needsCheck ? " Some pages are not checked yet." : ""}
            {safeHref(guide.url) ? <> <a href={safeHref(guide.url)}>{STRINGS.openGuide}</a></> : guide.url ? <> {guide.url}</> : null}
          </li>
        ))}
      </ul>
      <h3>Checked rules</h3>
      <RuleList rules={live} />
      <h3>Not checked yet</h3>
      <RuleList rules={draft.slice(0, 40)} />
    </>
  );
}

function RuleList({ rules }) {
  if (!rules.length) return <p>None.</p>;
  return (
    <div className="admin-list">
      {rules.map((rule) => (
        <article className="card" key={rule.id}>
          <p>{rule.text}</p>
          <p className="conf">{confidenceWords(rule)}</p>
          <p className="cite">
            {rule.sourceLabel}
            {rule.sourceDate ? `, ${plainDate(rule.sourceDate)}` : ""}
            {rule.page ? `, page ${rule.page}` : ""}.
            {safeHref(rule.sourceUrl) ? <> <a href={safeHref(rule.sourceUrl)}>{STRINGS.openGuide}</a></> : null}
          </p>
        </article>
      ))}
    </div>
  );
}
