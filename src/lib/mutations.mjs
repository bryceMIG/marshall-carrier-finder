import { clearEngineCache } from "./engine.mjs";
import { sql } from "./db.mjs";
import { looksLikeCredential, safeHref, scrubText } from "./format.mjs";

function blocked(viewer) {
  if (!viewer) return { error: "staff" };
  if (viewer.stage === "preview") return { preview: true };
  return null;
}

export async function saveFlag(viewer, { targetType, targetId, note }) {
  const stop = blocked(viewer);
  if (stop) return stop;
  const text = String(note || "").trim().slice(0, 2000);
  if (!text) return { error: "empty" };
  const rows = await sql(
    "insert into flags (target_type, target_id, agent_email, agent_sub, note) values ($1, $2, $3, $4, $5) returning id",
    [
      String(targetType || "answer").slice(0, 40),
      String(targetId || "answer").slice(0, 80),
      viewer.email,
      viewer.sub || "",
      text,
    ],
  );
  return { id: rows[0].id };
}

export async function setFlagStatus(viewer, id, status) {
  const stop = blocked(viewer);
  if (stop) return stop;
  if (viewer.role !== "admin") return { error: "admin" };
  const next = status === "closed" ? "closed" : "open";
  await sql("update flags set status = $1 where id = $2", [next, Number(id)]);
  return { ok: true };
}

export async function setHelpful(viewer, id, helpful) {
  const stop = blocked(viewer);
  if (stop) return stop;
  await sql("update question_log set helpful = $1 where id = $2 and agent_email = $3", [
    Boolean(helpful),
    Number(id),
    viewer.email,
  ]);
  return { ok: true };
}

export async function updateRule(viewer, id, patch) {
  const stop = blocked(viewer);
  if (stop) return stop;
  if (viewer.role !== "admin") return { error: "admin" };
  const oldRows = await sql("select * from rules where id = $1", [id]);
  const old = oldRows[0];
  if (!old) return { error: "missing" };
  const text = patch.text != null ? String(patch.text).slice(0, 4000) : old.text;
  const status = patch.status === "live" || patch.status === "draft" ? patch.status : old.status;
  const confidence = ["HIGH", "MEDIUM", "LOW"].includes(patch.confidence) ? patch.confidence : old.confidence;
  if (looksLikeCredential(text)) return { error: "secret" };
  await sql(
    "update rules set text = $1, status = $2, confidence = $3, last_verified = current_date, verified_by = $4 where id = $5",
    [text, status, confidence, viewer.email, id],
  );
  await sql(
    "insert into audit_log (entity, entity_id, action, old_value, new_value, actor_email, actor_sub) values ($1,$2,$3,$4,$5,$6,$7)",
    [
      "rule",
      String(id),
      "update",
      JSON.stringify({ text: old.text, status: old.status, confidence: old.confidence }),
      JSON.stringify({ text, status, confidence }),
      viewer.email,
      viewer.sub || "",
    ],
  );
  clearEngineCache();
  return { ok: true };
}

export async function updateGuideLink(viewer, id, link) {
  const stop = blocked(viewer);
  if (stop) return stop;
  if (viewer.role !== "admin") return { error: "admin" };
  const href = safeHref(link);
  if (!href) return { error: "link" };
  const oldRows = await sql("select drive_link from guides where id = $1", [Number(id)]);
  if (!oldRows[0]) return { error: "missing" };
  await sql("update guides set drive_link = $1 where id = $2", [href, Number(id)]);
  await sql(
    "insert into audit_log (entity, entity_id, action, old_value, new_value, actor_email, actor_sub) values ($1,$2,$3,$4,$5,$6,$7)",
    ["guide", String(id), "update", oldRows[0].drive_link || "", href, viewer.email, viewer.sub || ""],
  );
  clearEngineCache();
  return { ok: true };
}

export async function setConflictStatus(viewer, id, status) {
  const stop = blocked(viewer);
  if (stop) return stop;
  if (viewer.role !== "admin") return { error: "admin" };
  const next = status === "closed" ? "closed" : "open";
  await sql("update conflicts set status = $1 where id = $2", [next, Number(id)]);
  await sql(
    "insert into audit_log (entity, entity_id, action, old_value, new_value, actor_email, actor_sub) values ($1,$2,$3,$4,$5,$6,$7)",
    ["conflict", String(id), "update", "", next, viewer.email, viewer.sub || ""],
  );
  clearEngineCache();
  return { ok: true };
}

export async function exportTable(kind) {
  if (kind === "carriers") {
    const rows = await sql(
      "select name, type, portal_url, submission_email, notes from carriers where excluded = false order by name",
    );
    return rows.map((row) => ({ ...row, notes: scrubText(row.notes || "") }));
  }
  const rows = await sql(
    `select c.name as carrier, r.line, r.rule_type, r.status, r.confidence, r.source_kind, r.source_label, r.source_date, r.page, r.text
     from rules r join carriers c on c.id = r.carrier_id
     where c.excluded = false
     order by c.name, r.line, r.id`,
  );
  return rows.map((row) => ({ ...row, text: scrubText(row.text || "") }));
}

export function toCsv(rows) {
  if (!rows.length) return "carrier\n";
  const keys = Object.keys(rows[0]);
  const lines = [keys.join(",")];
  for (const row of rows) {
    lines.push(keys.map((key) => csvCell(row[key])).join(","));
  }
  return lines.join("\n") + "\n";
}

function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  if (/[",\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}
