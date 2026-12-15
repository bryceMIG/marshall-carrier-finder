import { notFound } from "next/navigation";
import { STRINGS } from "../../../lib/copy.mjs";
import { currentViewer } from "../../../lib/auth.mjs";
import { sql } from "../../../lib/db.mjs";
import { isHiddenName, plainDate, safeHref, scrubText } from "../../../lib/format.mjs";

export const dynamic = "force-dynamic";

export default async function GuidePage({ params }) {
  const viewer = await currentViewer();
  if (viewer.role !== "admin") notFound();
  const { id } = await params;
  const guideId = Number(id);
  if (!Number.isInteger(guideId)) notFound();
  const rows = await sql(
    `select g.id, g.plain_title, g.title, g.version_date, g.drive_link, g.parse_status, g.n_needs_check, g.sender, g.subject, c.name, c.active
     from guides g join carriers c on c.id = g.carrier_id
     where g.id = $1 and c.excluded = false and c.active = true`,
    [guideId],
  );
  const guide = rows[0];
  if (!guide || isHiddenName(guide.name) || isHiddenName(guide.title)) notFound();
  const pages = await sql(
    "select page, text, needs_check from guide_pages where guide_id = $1 order by page limit 12",
    [guideId],
  );
  const href = safeHref(guide.drive_link);
  return (
    <>
      <h2>{guide.plain_title || guide.title}</h2>
      <p>{guide.name}{guide.version_date ? `, ${plainDate(guide.version_date)}` : ""}.</p>
      {guide.sender ? <p>Email from {scrubText(guide.sender)}.</p> : null}
      {guide.n_needs_check ? <p className="note">Some pages are not checked yet. Do not treat those lines as final.</p> : null}
      {href ? <p><a href={href}>{STRINGS.openGuide}</a></p> : <p className="note">{guide.drive_link || STRINGS.pendingLink}</p>}
      {viewer.role === "admin" && !href ? (
        <form className="stack" action="/api/admin/guide" method="post">
          <input type="hidden" name="id" value={guide.id} />
          <label>
            {STRINGS.pasteLink}
            <input name="link" type="url" required placeholder="https://" />
          </label>
          <button type="submit">{STRINGS.saveLink}</button>
        </form>
      ) : null}
      {pages.map((page) => (
        <article className="card" key={page.page}>
          <h3>Page {page.page}{page.needs_check ? " (not checked yet)" : ""}</h3>
          <p>{scrubText(page.text).slice(0, 6000)}</p>
        </article>
      ))}
    </>
  );
}
