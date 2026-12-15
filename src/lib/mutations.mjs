import { clearEngineCache } from "./engine.mjs";
import { sql } from "./db.mjs";
import { cleanCarrierLines, draftRulesFromPages, findCloseCarrier, linesForGuide, pairWithCurrent, withOlderNote } from "./intake.mjs";
import { pagesFromPdf } from "./pdf-text.mjs";
import { isHiddenName, looksLikeCredential, plainDate, safeHref, scrubText } from "./format.mjs";

const MAX_PDF = 8 * 1024 * 1024;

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

export async function addGuide(viewer, input) {
  const stop = blocked(viewer);
  if (stop) return stop;
  if (viewer.role !== "admin") return { error: "admin" };
  const date = String(input.date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "date" };
  const fileBytes = input.fileBytes && input.fileBytes.length ? input.fileBytes : null;
  if (fileBytes && fileBytes.length > MAX_PDF) return { error: "big" };
  const sender = String(input.sender || "").trim().slice(0, 200);
  const subject = String(input.subject || "").trim().slice(0, 300);
  const body = String(input.body || "").replace(/\u0000/g, "").trim().slice(0, 100000);
  let pages = [];
  let kind = "email";
  let fileName = "";
  if (fileBytes) {
    kind = "pdf";
    fileName = String(input.fileName || "guide.pdf").split(/[/\\]/).pop().slice(0, 180);
    if (!/\.pdf$/i.test(fileName)) return { error: "file" };
    try {
      pages = await pagesFromPdf(fileBytes);
    } catch {
      return { error: "read" };
    }
  } else if (body) {
    if (!sender) return { error: "sender" };
    pages = [{ page: 1, text: body }];
  } else {
    return { error: "file" };
  }
  if (pages.some((page) => looksLikeCredential(page.text))) return { error: "secret" };
  const picked = String(input.carrierId || "").trim();
  let carrier;
  let carrierId;
  let lineOverride = null;
  if (picked === "new") {
    const made = await createPendingCarrier(viewer, input.newCarrier || {});
    if (!made.ok) return made;
    carrier = made.carrier;
    carrierId = carrier.id;
    lineOverride = made.lines;
  } else {
    carrierId = Number(picked);
    if (!Number.isInteger(carrierId)) return { error: "carrier" };
    const carriers = await sql("select id, name, excluded from carriers where id = $1", [carrierId]);
    carrier = carriers[0];
    if (!carrier || carrier.excluded || isHiddenCarrier(carrier.name)) return { error: "carrier" };
  }
  const blob = pages.map((page) => page.text).join("\n");
  const lines = lineOverride?.length ? lineOverride : linesForGuide(`${subject}\n${blob}`);
  const title = kind === "pdf" ? fileName.replace(/\.pdf$/i, "") : (subject || "Carrier email");
  const label = kind === "pdf" ? `${carrier.name} guide` : `${carrier.name} email`;
  const readable = pages.filter((page) => page.text.length >= 40).length;
  const guideRows = await sql(
    `insert into guides (
      id, carrier_id, line_raw, lines, title, plain_title, version_date, source_kind, parse_status,
      n_pages, n_needs_check, confidence, is_latest, stale, notes, sender, subject,
      added_by, added_at, file_name, file_bytes
    )
    select coalesce((select max(id) from guides), 0) + 1, $1, $2, $3::jsonb, $4, $5, $6, $7, $8,
      $9, $10, 'HIGH', false, false, $11, $12, $13, $14, now(), $15, $16
    returning id`,
    [
      carrierId,
      lines.join(";"),
      JSON.stringify(lines),
      title,
      label,
      date,
      kind === "email" ? "carrier_email" : "guide",
      readable ? "ok" : "needs_check",
      pages.length,
      pages.length - readable,
      kind === "email" ? "Added from a company email. Not live until an admin approves it." : "Added from a PDF. Not live until an admin approves it.",
      sender,
      subject,
      viewer.email,
      fileName,
      fileBytes,
    ],
  );
  const guideId = guideRows[0].id;
  for (const page of pages) {
    const thin = page.text.length < 40;
    await sql(
      `insert into guide_pages (id, guide_id, page, text, method, needs_check, check_reason)
       select coalesce((select max(id) from guide_pages), 0) + 1, $1, $2, $3, $4, $5, $6`,
      [guideId, page.page, page.text || "", kind === "pdf" ? "pdf" : "email", thin, thin ? "too little text" : ""],
    );
  }
  await sql(
    "update guide_pages set tsv = to_tsvector('simple', left(coalesce(text, ''), 100000)) where guide_id = $1",
    [guideId],
  );
  const rules = draftRulesFromPages({
    pages,
    lines,
    date,
    kind,
    sender,
    subject,
    label,
    guideId,
  });
  let n = 0;
  for (const rule of rules) {
    n += 1;
    await sql(
      `insert into rules (
        id, carrier_id, line, rule_type, text, conditions, hard, source_kind, source_label, guide_id, page,
        source_url, source_date, source_sender, source_subject, quote, confidence, status, verify_flag, last_verified, verified_by
      ) values (
        $1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'HIGH','draft',false,null,''
      )`,
      [
        `new-${guideId}-p${rule.page}-n${n}`,
        carrierId,
        rule.line,
        rule.ruleType,
        rule.text,
        JSON.stringify(rule.conditions || {}),
        Boolean(rule.hard),
        rule.sourceKind,
        label,
        guideId,
        rule.page,
        "",
        date,
        sender,
        subject,
        (rule.quote || "").slice(0, 800),
      ],
    );
  }
  await sql(
    "insert into audit_log (entity, entity_id, action, old_value, new_value, actor_email, actor_sub) values ($1,$2,$3,$4,$5,$6,$7)",
    [
      "guide",
      String(guideId),
      "add",
      "",
      JSON.stringify({ carrier: carrier.name, date, kind, sender, title, rules: rules.length }),
      viewer.email,
      viewer.sub || "",
    ],
  );
  clearEngineCache();
  return { ok: true, guideId, carrierId, rules: rules.length };
}

async function createPendingCarrier(viewer, input) {
  const name = String(input.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const note = String(input.note || "").replace(/\s+/g, " ").trim().slice(0, 1000);
  const lines = cleanCarrierLines(input.lines);
  if (/\bcitizens?\b/i.test(name) || /\bcitizens?\b/i.test(note)) return { error: "hidden" };
  if (name.length < 2) return { error: "name" };
  if (!lines.length) return { error: "lines" };
  if (looksLikeCredential(name) || looksLikeCredential(note)) return { error: "secret" };
  const existing = await sql("select name, aliases, excluded from carriers");
  const close = findCloseCarrier(name, existing.filter((row) => !row.excluded));
  if (close?.error) return close;
  let rows;
  try {
    rows = await sql(
      `insert into carriers (name, aliases, type, lines, notes, active, excluded)
       values ($1, '[]'::jsonb, 'admitted', $2::jsonb, $3, false, false)
       returning id, name`,
      [name, JSON.stringify(lines), note],
    );
  } catch (error) {
    if (error.code === "23505" || /unique/i.test(String(error.message || ""))) return { error: "dup", match: name };
    throw error;
  }
  const carrier = rows[0];
  await sql(
    "insert into audit_log (entity, entity_id, action, old_value, new_value, actor_email, actor_sub) values ($1,$2,$3,$4,$5,$6,$7)",
    ["carrier", String(carrier.id), "add", "", JSON.stringify({ name, lines, note }), viewer.email, viewer.sub || ""],
  );
  return { ok: true, carrier, lines };
}

function isHiddenCarrier(name) {
  return /\bcitizens?\b/i.test(String(name || ""));
}

export async function approveGuide(viewer, guideId) {
  const stop = blocked(viewer);
  if (stop) return stop;
  if (viewer.role !== "admin") return { error: "admin" };
  const id = Number(guideId);
  if (!Number.isInteger(id)) return { error: "missing" };
  const guides = await sql("select * from guides where id = $1", [id]);
  const guide = guides[0];
  if (!guide) return { error: "missing" };
  if (guide.approved_by) return { error: "approved" };
  const drafts = await sql("select * from rules where guide_id = $1 and status = 'draft'", [id]);
  const current = await sql(
    "select * from rules where carrier_id = $1 and status = 'live' and (guide_id is null or guide_id <> $2)",
    [guide.carrier_id, id],
  );
  const pairs = pairWithCurrent(drafts, current);
  for (const pair of pairs) {
    const text = withOlderNote(pair.draft.text, pair.old);
    await sql(
      "update rules set text = $1, status = 'live', last_verified = current_date, verified_by = $2 where id = $3",
      [text, viewer.email, pair.draft.id],
    );
    if (pair.old && String(pair.old.text || "").trim() !== String(pair.draft.text || "").trim()) {
      const oldWhen = plainDate(pair.old.source_date) || "an earlier date";
      const newWhen = plainDate(guide.version_date) || "the new date";
      await sql(
        "insert into conflicts (carrier_id, field_name, summary, rule_a, rule_b, status) values ($1,$2,$3,$4,$5,'open')",
        [
          guide.carrier_id,
          "intake",
          `The ${newWhen} guide and the ${oldWhen} guide do not match. We use the newer one. The old guide is still here.`,
          pair.draft.id,
          pair.old.id,
          ],
      );
    }
  }
  await sql(
    "update guides set approved_by = $1, approved_at = now(), is_latest = true where id = $2",
    [viewer.email, id],
  );
  await sql("update carriers set active = true where id = $1", [guide.carrier_id]);
  await sql(
    "insert into audit_log (entity, entity_id, action, old_value, new_value, actor_email, actor_sub) values ($1,$2,$3,$4,$5,$6,$7)",
    [
      "guide",
      String(id),
      "approve",
      JSON.stringify({ added_by: guide.added_by || "" }),
      JSON.stringify({ rules: drafts.length, date: guide.version_date }),
      viewer.email,
      viewer.sub || "",
    ],
  );
  clearEngineCache();
  return { ok: true, guideId: id };
}

export async function setCarrierActive(viewer, id, active) {
  if (!viewer || viewer.role !== "admin") return { error: "admin" };
  const carrierId = Number(id);
  if (!Number.isInteger(carrierId)) return { error: "missing" };
  const rows = await sql("select id, name, active, excluded from carriers where id = $1", [carrierId]);
  const row = rows[0];
  if (!row || row.excluded || isHiddenName(row.name)) return { error: "missing" };
  const next = active === true || active === "true";
  await sql("update carriers set active = $1 where id = $2", [next, carrierId]);
  await sql(
    "insert into audit_log (entity, entity_id, action, old_value, new_value, actor_email, actor_sub) values ($1,$2,$3,$4,$5,$6,$7)",
    ["carrier", String(carrierId), next ? "show" : "hide", String(row.active), String(next), viewer.email, viewer.sub || ""],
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
