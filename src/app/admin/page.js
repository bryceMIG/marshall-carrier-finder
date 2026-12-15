import { STRINGS } from "../../lib/copy.mjs";
import { currentViewer } from "../../lib/auth.mjs";
import AdminLogin from "../../components/AdminLogin.js";
import { sql } from "../../lib/db.mjs";
import { plainDate, safeHref } from "../../lib/format.mjs";

export const dynamic = "force-dynamic";

export default async function AdminPage({ searchParams }) {
  const viewer = await currentViewer();
  const sp = await searchParams;
  if (viewer.role !== "admin") return <AdminLogin error={String(sp.error || "")} />;
  const tab = String(sp.tab || "flags");
  const q = String(sp.q || "").trim();
  return (
    <>
      <h2>{STRINGS.admin}</h2>
      <nav>
        <a href="/admin?tab=flags">Flags</a>
        <a href="/admin?tab=conflicts">Conflicts</a>
        <a href="/admin?tab=rules">Rules</a>
        <a href="/admin?tab=stale">Old guides</a>
        <a href="/admin?tab=audit">Audit</a>
        <a href="/admin/add">{STRINGS.addGuide}</a>
      </nav>
      <p>
        <a href="/api/admin/export?kind=rules&format=csv">Download rules (CSV)</a>
        {" · "}
        <a href="/api/admin/export?kind=rules&format=json">Download rules (JSON)</a>
      </p>
      {tab === "flags" ? <Flags /> : null}
      {tab === "conflicts" ? <Conflicts /> : null}
      {tab === "rules" ? <Rules q={q} /> : null}
      {tab === "stale" ? <Stale /> : null}
      {tab === "audit" ? <Audit /> : null}
    </>
  );
}

async function Flags() {
  const rows = await sql(
    "select id, target_type, target_id, agent_email, note, status, created_at from flags order by id desc limit 100",
  );
  if (!rows.length) return <p>No flags yet.</p>;
  return (
    <div className="admin-list">
      {rows.map((row) => (
        <article className="card" key={row.id}>
          <p>{row.note}</p>
          <p className="help">{row.agent_email} · {row.target_type} {row.target_id} · {row.status}</p>
          {row.status === "open" ? (
            <form action="/api/admin/flag" method="post">
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="status" value="closed" />
              <button type="submit">Mark done</button>
            </form>
          ) : null}
        </article>
      ))}
    </div>
  );
}

async function Conflicts() {
  const rows = await sql(
    `select f.id, f.summary, f.status, c.name
     from conflicts f left join carriers c on c.id = f.carrier_id
     where c.excluded = false or c.id is null
     order by f.id desc limit 80`,
  );
  if (!rows.length) return <p>No open mismatches.</p>;
  return (
    <div className="admin-list">
      {rows.map((row) => (
        <article className="card" key={row.id}>
          <h3>{row.name}</h3>
          <p>{row.summary}</p>
          <p>{row.status}</p>
          {row.status === "open" ? (
            <form action="/api/admin/conflict" method="post">
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="status" value="closed" />
              <button type="submit">Mark checked</button>
            </form>
          ) : null}
        </article>
      ))}
    </div>
  );
}

async function Rules({ q }) {
  const rows = q
    ? await sql(
      `select r.id, r.text, r.status, r.confidence, r.line, c.name
       from rules r join carriers c on c.id = r.carrier_id
       where c.excluded = false and (c.name ilike $1 or r.text ilike $1)
       order by c.name limit 30`,
      ["%" + q.replace(/[%_]/g, "") + "%"],
    )
    : [];
  return (
    <>
      <form className="stack" method="get">
        <input type="hidden" name="tab" value="rules" />
        <label>
          Find a rule
          <input name="q" defaultValue={q} />
        </label>
        <button type="submit">Look</button>
      </form>
      {!q ? <p className="help">Type a company name to edit a rule.</p> : null}
      <div className="admin-list">
        {rows.map((row) => (
          <form className="card stack" key={row.id} action="/api/admin/rule" method="post">
            <h3>{row.name} · {row.line}</h3>
            <input type="hidden" name="id" value={row.id} />
            <label>
              Rule
              <textarea name="text" defaultValue={row.text} />
            </label>
            <label>
              Status
              <select name="status" defaultValue={row.status}>
                <option value="live">Checked</option>
                <option value="draft">Not checked yet</option>
              </select>
            </label>
            <label>
              How sure
              <select name="confidence" defaultValue={row.confidence}>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </label>
            <button type="submit">Save rule</button>
          </form>
        ))}
      </div>
    </>
  );
}

async function Stale() {
  const rows = await sql(
    `select g.id, g.plain_title, g.version_date, g.drive_link, g.parse_status, g.n_needs_check, c.name
     from guides g join carriers c on c.id = g.carrier_id
     where c.excluded = false and (g.stale = true or g.n_needs_check > 0 or coalesce(g.parse_status, '') not like 'ok%')
     order by c.name, g.title limit 150`,
  );
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.id}>
          {row.name}: <a href={`/guides/${row.id}`}>{row.plain_title}</a>
          {row.version_date ? ` (${plainDate(row.version_date)})` : ""} — {row.parse_status}
          {row.n_needs_check ? `, ${row.n_needs_check} pages to check` : ""}
          {safeHref(row.drive_link) ? <> · <a href={safeHref(row.drive_link)}>{STRINGS.openGuide}</a></> : null}
        </li>
      ))}
    </ul>
  );
}

async function Audit() {
  const rows = await sql(
    "select id, entity, entity_id, action, actor_email, created_at from audit_log order by id desc limit 50",
  );
  if (!rows.length) return <p>No edits yet.</p>;
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.id}>{row.actor_email} {row.action} {row.entity} {row.entity_id}</li>
      ))}
    </ul>
  );
}
