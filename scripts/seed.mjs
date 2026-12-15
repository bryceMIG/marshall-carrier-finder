import { readdirSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { FRESH_LINK } from "../src/lib/copy.mjs";
import { ACTIVE_SET } from "../src/lib/office-carriers.mjs";
import { closeDb, sql } from "../src/lib/db.mjs";
import { extractPageRules, linesFromRaw } from "../src/lib/extract.mjs";
import { isHiddenName, looksLikeCredential, safeHref } from "../src/lib/format.mjs";

const VERSION = "2026-12-15.6";
const RENAMES = {
  "Stand Insurance": "Stand",
  Sagesure: "SageSure",
  Typtap: "TypTap",
  Core: "CORE",
};
const TYPES = {
  "Neptune Flood": "flood",
  "Wright Flood": "flood",
  "Selective (NFIP)": "NFIP",
  "Burns & Wilcox": "MGA-wholesaler",
  Tapco: "MGA-wholesaler",
  "Bass Underwriters": "MGA-wholesaler",
  Swyfft: "E&S",
  Velocity: "E&S",
};
const SHEET_NAMES = {
  AAA: "AAA",
  ASI: "ASI",
  "ASI - 5000 or less sq feet": "ASI",
  "Allstate HO3 (2002 and Newer)": "Allstate",
  "American Integrity": "American Integrity",
  "American Integrity Select": "American Integrity",
  "American Platinum": "American Platinum",
  "American Traditions": "American Traditions & Modern USA",
  "Apex Star": "Star(Apex)",
  Avatar: "Avatar",
  Bankers: "Bankers",
  Bass: "Bass Underwriters",
  CORE: "CORE",
  Cabrillo: "Cabrillo and Orange Insurance Exchange",
  "Cabrillo - Orange": "Cabrillo and Orange Insurance Exchange",
  "Cabrillo Coastal": "Cabrillo and Orange Insurance Exchange",
  "Capitol Preferred": "Capitol Preferred",
  "Castle Key": "Castle Key",
  Centauri: "Centauri - Lilypad",
  Citizens: "Citizens",
  Cypress: "Cypress P&C",
  Edison: "Edison",
  "Federated National": "Federated National",
  "Fl Peninsula": "Florida Peninsula",
  "Florida Family": "Florida Family",
  "Florida Peninsula": "Florida Peninsula",
  Frontline: "Frontline",
  Heritage: "Heritage",
  "Homeowners Choice": "Homeowners Choice",
  "Johnson & Johnson": "Johnson & Johnson",
  Lloyds: "Lloyds(Federated)",
  Loggerhead: "Loggerhead",
  Mangrove: "Mangrove",
  Monarch: "Monarch National",
  "Monarch National": "Monarch National",
  "National Fire & Marine": "National Fire & Marine",
  Olympus: "Olympus",
  Orchid: "Orchid",
  "Orion 180": "Orion180",
  Ovation: "Ovation",
  Patriot: "Patriot Select",
  SFIC: "Southern Fidelity Insurance Company",
  SLIDE: "Slide",
  "STAR CASUALTY": "Star Casualty",
  Sagesure: "SageSure",
  "Sagesure E&S Wilshire": "SageSure",
  "Security First": "Security First",
  "Southern Oak": "Southern Oak",
  "St Johns": "St Johns",
  "St. Johns": "St Johns",
  Stillwater: "Stillwater",
  Swyfft: "Swyfft",
  Sypher: "Sypher",
  TRUE: "True Property",
  TYPTAP: "TypTap",
  "Towerhill Exchange": "Tower Hill",
  Trident: "Trident",
  "United P&C": "United P&C",
  "Universal NA / ONE ALIANCE": "Universal NA",
  "Universal P&C": "Universal P&C",
  VYRD: "Vyrd",
  Velocity: "Velocity",
  "Velocity Surplus": "Velocity",
  Viceroy: "Viceroy",
};

const NO_GUIDE = [
  "AonEdge", "Assurant", "Bass Underwriters", "Bristol West", "Flood Risk Solutions",
  "Flow Flood", "Geico", "GIG Insurance", "Hagerty", "Hull & Co", "Infinity", "Nationwide",
  "NFIP Direct FEMA", "Safeco", "Seacoast UW", "Wellcare", "Selective (NFIP)",
];

function displayName(name) {
  return RENAMES[name] || name;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n") {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else if (c !== "\r") cur += c;
  }
  if (cur.length || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell !== ""));
}

function csvObjects(path) {
  const raw = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  const rows = parseCsv(raw);
  const head = rows.shift();
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ""])));
}

function confidenceFor(date, bucket) {
  if (bucket && bucket.includes("HIGH")) return "HIGH";
  if (bucket && bucket.includes("MEDIUM")) return "MEDIUM";
  if (!date) return "MEDIUM";
  return date >= "2024-12-15" ? "HIGH" : "MEDIUM";
}

function plainTitle(carrier, lines) {
  const word = {
    HO3: "home", HO5: "home", HO6: "condo", HO4: "renters", DP3: "rental home",
    DP1: "rental home", flood: "flood", "wind-only": "wind", BOP: "business",
    GL: "liability",
  }[lines[0]] || "guide";
  return `${carrier} ${word} guide`;
}

function asDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : null;
}

async function insertChunk(table, columns, rows, size = 20) {
  const casts = { lines: "jsonb", conditions: "jsonb", aliases: "jsonb", territory: "jsonb" };
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    const params = [];
    const values = chunk.map((row) => {
      const ph = row.map((value, ci) => {
        params.push(value === undefined ? null : value);
        const cast = casts[columns[ci]] ? `::${casts[columns[ci]]}` : "";
        return `$${params.length}${cast}`;
      });
      return `(${ph.join(",")})`;
    });
    await sql(
      `insert into ${table} (${columns.join(",")}) values ${values.join(",")}`,
      params,
    );
    if (i && i % 500 === 0) console.log(`  ${table} ${i}`);
  }
}

async function loadKeptGuides() {
  try {
    const guides = await sql(
      `select g.id, g.line_raw, g.lines, g.title, g.plain_title, g.version_date, g.drive_link, g.source_kind,
        g.parse_status, g.n_pages, g.n_needs_check, g.confidence, g.is_latest, g.stale, g.notes, g.folder_link,
        g.sender, g.subject, g.added_by, g.added_at, g.approved_by, g.approved_at, g.file_name, g.file_bytes,
        c.name as carrier_name, c.lines as carrier_lines, c.notes as carrier_notes, c.active as carrier_active,
        c.type as carrier_type, c.aliases as carrier_aliases
       from guides g join carriers c on c.id = g.carrier_id
       where coalesce(g.added_by, '') <> ''`,
    );
    if (!guides.length) return [];
    const ids = guides.map((guide) => Number(guide.id)).filter((id) => Number.isInteger(id));
    const idList = ids.join(",");
    const pages = await sql(`select guide_id, page, text, method, ocr_conf, needs_check, check_reason from guide_pages where guide_id in (${idList})`);
    const rules = await sql(`select * from rules where guide_id in (${idList})`);
    return guides.map((guide) => ({
      guide,
      pages: pages.filter((page) => Number(page.guide_id) === Number(guide.id)),
      rules: rules.filter((rule) => Number(rule.guide_id) === Number(guide.id)),
    }));
  } catch (error) {
    console.log("seed: no added guides to keep", error.message);
    return [];
  }
}

async function restoreKeptGuides(kept, idByName) {
  if (!kept?.length) return;
  for (const item of kept) {
    let carrierId = idByName.get(item.guide.carrier_name);
    if (!carrierId) {
      if (isHiddenName(item.guide.carrier_name)) {
        console.log("seed: skipped a hidden added guide");
        continue;
      }
      const found = await sql("select id from carriers where name = $1", [item.guide.carrier_name]);
      if (found[0]) {
        carrierId = found[0].id;
      } else {
        const lines = typeof item.guide.carrier_lines === "string" ? item.guide.carrier_lines : JSON.stringify(item.guide.carrier_lines || []);
        const aliases = typeof item.guide.carrier_aliases === "string" ? item.guide.carrier_aliases : JSON.stringify(item.guide.carrier_aliases || []);
        const made = await sql(
          `insert into carriers (name, aliases, type, lines, notes, active, excluded)
           values ($1, $2::jsonb, $3, $4::jsonb, $5, $6, false)
           returning id`,
          [
            item.guide.carrier_name,
            aliases,
            item.guide.carrier_type || "admitted",
            lines,
            item.guide.carrier_notes || "",
            item.guide.carrier_active !== false,
          ],
        );
        carrierId = made[0].id;
      }
      idByName.set(item.guide.carrier_name, carrierId);
    }
    const taken = await sql("select id from guides where id = $1", [item.guide.id]);
    let guideId = item.guide.id;
    if (taken.length) {
      const next = await sql("select coalesce(max(id), 0) + 1 as id from guides");
      guideId = next[0].id;
    }
    const lines = typeof item.guide.lines === "string" ? item.guide.lines : JSON.stringify(item.guide.lines || []);
    await sql(
      `insert into guides (
        id, carrier_id, line_raw, lines, title, plain_title, version_date, drive_link, source_kind, parse_status,
        n_pages, n_needs_check, confidence, is_latest, stale, notes, folder_link, sender, subject,
        added_by, added_at, approved_by, approved_at, file_name, file_bytes
      ) values (
        $1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25
      )`,
      [
        guideId,
        carrierId,
        item.guide.line_raw || "",
        lines,
        item.guide.title || "",
        item.guide.plain_title || "",
        item.guide.version_date || null,
        item.guide.drive_link || null,
        item.guide.source_kind || "guide",
        item.guide.parse_status || "",
        item.guide.n_pages || 0,
        item.guide.n_needs_check || 0,
        item.guide.confidence || "HIGH",
        item.guide.is_latest,
        Boolean(item.guide.stale),
        item.guide.notes || "",
        item.guide.folder_link || "",
        item.guide.sender || "",
        item.guide.subject || "",
        item.guide.added_by || "",
        item.guide.added_at || null,
        item.guide.approved_by || "",
        item.guide.approved_at || null,
        item.guide.file_name || "",
        item.guide.file_bytes || null,
      ],
    );
    for (const page of item.pages) {
      await sql(
        `insert into guide_pages (id, guide_id, page, text, method, ocr_conf, needs_check, check_reason)
         select coalesce((select max(id) from guide_pages), 0) + 1, $1, $2, $3, $4, $5, $6, $7`,
        [
          guideId,
          page.page,
          page.text || "",
          page.method || "",
          page.ocr_conf == null ? null : Number(page.ocr_conf),
          Boolean(page.needs_check),
          page.check_reason || "",
        ],
      );
    }
    for (const rule of item.rules) {
      const conditions = typeof rule.conditions === "string" ? rule.conditions : JSON.stringify(rule.conditions || {});
      const ruleId = taken.length ? `${rule.id}-kept-${guideId}` : rule.id;
      await sql(
        `insert into rules (
          id, carrier_id, line, rule_type, text, conditions, hard, source_kind, source_label, guide_id, page,
          source_url, source_date, source_sender, source_subject, quote, confidence, status, verify_flag, last_verified, verified_by
        ) values (
          $1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21
        )`,
        [
          ruleId,
          carrierId,
          rule.line,
          rule.rule_type,
          rule.text,
          conditions,
          Boolean(rule.hard),
          rule.source_kind,
          rule.source_label || "",
          guideId,
          rule.page,
          rule.source_url || "",
          rule.source_date || null,
          rule.source_sender || "",
          rule.source_subject || "",
          rule.quote || "",
          rule.confidence || "HIGH",
          rule.status || "draft",
          Boolean(rule.verify_flag),
          rule.last_verified || null,
          rule.verified_by || "",
        ],
      );
    }
    console.log("seed: kept added guide", guideId, item.guide.carrier_name);
  }
}

function loadLibrary() {
  const guides = JSON.parse(readFileSync("data/library/guides.json", "utf8"));
  const pages = [];
  const files = readdirSync("data/library")
    .filter((name) => /^pages-\d+\.jsonl$/.test(name))
    .sort();
  if (!Array.isArray(guides) || files.length === 0) throw new Error("carrier guide text is missing");
  for (const file of files) {
    for (const line of readFileSync(`data/library/${file}`, "utf8").split("\n")) {
      if (!line) continue;
      pages.push(JSON.parse(line));
    }
  }
  return { guides, pages };
}

async function unhideCitizens() {
  await sql("update carriers set excluded = false, active = true where lower(name) = 'citizens'");
  const carriers = await sql("select id from carriers where lower(name) = 'citizens'");
  if (!carriers[0]) return;
  const carrierId = carriers[0].id;
  const have = await sql("select count(*)::int as n from rules where carrier_id = $1", [carrierId]);
  if (have[0].n > 0) return;
  const pages = await sql(
    `select p.page, p.text, p.needs_check, g.id as guide_id, g.lines, g.plain_title, g.title,
            g.version_date, g.drive_link, g.confidence, g.source_kind, g.is_latest
     from guide_pages p join guides g on g.id = p.guide_id
     where g.carrier_id = $1`,
    [carrierId],
  );
  const ruleRows = [];
  let n = 0;
  for (const page of pages) {
    const lines = Array.isArray(page.lines) ? page.lines : [];
    const extracted = extractPageRules({
      text: String(page.text || ""),
      needsCheck: Boolean(page.needs_check),
      confidence: page.confidence,
      guideId: page.guide_id,
      page: page.page,
      lines,
      sourceKind: page.source_kind || "guide",
      sourceLabel: page.plain_title || page.title || "Citizens guide",
      sourceUrl: safeHref(page.drive_link) || "",
      sourceDate: page.version_date || "",
      sender: "",
      subject: "",
      isLatest: page.is_latest !== false,
    });
    for (const rule of extracted) {
      if (looksLikeCredential(rule.text) || looksLikeCredential(rule.quote)) continue;
      n += 1;
      ruleRows.push([
        `g${page.guide_id}p${page.page}n${n}`,
        carrierId,
        rule.line,
        rule.ruleType,
        rule.text,
        JSON.stringify(rule.conditions || {}),
        Boolean(rule.hard),
        rule.sourceKind,
        rule.sourceLabel,
        rule.guideId,
        rule.page,
        rule.sourceUrl,
        rule.sourceDate || null,
        "",
        "",
        (rule.quote || "").slice(0, 800),
        rule.confidence,
        rule.status,
        false,
        rule.status === "live" ? asDate(rule.sourceDate) : null,
        "",
      ]);
    }
  }
  if (!ruleRows.length) return;
  await insertChunk(
    "rules",
    ["id", "carrier_id", "line", "rule_type", "text", "conditions", "hard", "source_kind", "source_label", "guide_id", "page", "source_url", "source_date", "source_sender", "source_subject", "quote", "confidence", "status", "verify_flag", "last_verified", "verified_by"],
    ruleRows,
  );
  console.log("seed: citizens rules", ruleRows.length);
}

async function importCitizensManual() {
  const carriers = await sql("select id from carriers where lower(name) = 'citizens'");
  if (!carriers[0]) return;
  const driveId = "1p3TbHqwUzJvIF6GxDKECfHfRX3h8a7C1";
  const existing = await sql("select id from guides where drive_file_id = $1", [driveId]);
  if (existing[0]) return;
  const manual = JSON.parse(readFileSync("data/library/citizens-uw-2024.json", "utf8"));
  const guideId = 22001;
  const taken = await sql("select id from guides where id = $1", [guideId]);
  if (taken[0]) throw new Error("citizens manual guide id is already used");
  const carrierId = carriers[0].id;
  const lines = manual.lines || ["HO3", "HO6"];
  const link = safeHref(`https://drive.google.com/file/d/${driveId}/view`);
  const needs = manual.pages.filter((page) => page.needs_check).length;
  const parseStatus = needs ? `ok_with_${needs}_needs_check_pages` : "ok";
  await sql(
    `insert into guides (
      id, carrier_id, line_raw, lines, title, plain_title, version_date, drive_file_id, drive_link,
      source_kind, parse_status, n_pages, n_needs_check, confidence, is_latest, stale, notes,
      folder_link, sender, subject, added_by, added_at, approved_by, approved_at, file_name
    ) values (
      $1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,
      'guide',$10,$11,$12,'MEDIUM',true,false,'',
      '','','','office',now(),'office',now(),$13
    )`,
    [
      guideId,
      carrierId,
      lines.join(", "),
      JSON.stringify(lines),
      manual.title,
      manual.plain_title,
      manual.version_date,
      driveId,
      link,
      parseStatus,
      manual.pages.length,
      needs,
      manual.file_name,
    ],
  );
  const pageRows = manual.pages.map((page) => [
    2210000 + page.page,
    guideId,
    page.page,
    String(page.text || "").replace(/\u0000/g, ""),
    "ocr",
    page.ocr_conf == null ? null : Number(page.ocr_conf),
    Boolean(page.needs_check),
    page.check_reason || "",
  ]);
  await insertChunk(
    "guide_pages",
    ["id", "guide_id", "page", "text", "method", "ocr_conf", "needs_check", "check_reason"],
    pageRows,
    12,
  );
  const ruleRows = [];
  let n = 0;
  for (const page of manual.pages) {
    const extracted = extractPageRules({
      text: String(page.text || ""),
      needsCheck: Boolean(page.needs_check),
      confidence: "MEDIUM",
      guideId,
      page: page.page,
      lines,
      sourceKind: "guide",
      sourceLabel: manual.plain_title,
      sourceUrl: link,
      sourceDate: manual.version_date,
      sender: "",
      subject: "",
      isLatest: true,
    });
    for (const rule of extracted) {
      if (looksLikeCredential(rule.text) || looksLikeCredential(rule.quote)) continue;
      n += 1;
      ruleRows.push([
        `g${guideId}p${page.page}n${n}`,
        carrierId,
        rule.line,
        rule.ruleType,
        rule.text,
        JSON.stringify(rule.conditions || {}),
        Boolean(rule.hard),
        rule.sourceKind,
        rule.sourceLabel,
        guideId,
        page.page,
        link,
        manual.version_date,
        "",
        "",
        (rule.quote || "").slice(0, 800),
        rule.confidence,
        rule.status,
        Boolean(page.needs_check),
        rule.status === "live" ? asDate(manual.version_date) : null,
        rule.status === "live" ? "office" : "",
      ]);
    }
  }
  if (ruleRows.length) {
    await insertChunk(
      "rules",
      ["id", "carrier_id", "line", "rule_type", "text", "conditions", "hard", "source_kind", "source_label", "guide_id", "page", "source_url", "source_date", "source_sender", "source_subject", "quote", "confidence", "status", "verify_flag", "last_verified", "verified_by"],
      ruleRows,
    );
  }
  console.log("seed: citizens 2024 manual", manual.pages.length, "pages,", needs, "need a check,", ruleRows.length, "rules");
}

async function refreshWaterHeaterRules() {
  await sql("delete from rules where id like 'whg%'");
  const pages = await sql(
    `select p.page, p.text, p.needs_check, g.id as guide_id, g.lines, g.plain_title, g.version_date,
            g.drive_link, g.confidence, g.source_kind, g.is_latest, g.carrier_id
     from guide_pages p
     join guides g on g.id = p.guide_id
     join carriers c on c.id = g.carrier_id
     where c.active = true and c.excluded = false
       and p.needs_check = false
       and p.text ~* 'water heater'`,
  );
  const ruleRows = [];
  for (const page of pages) {
    const lines = Array.isArray(page.lines) ? page.lines : [];
    const extracted = extractPageRules({
      text: String(page.text || ""),
      needsCheck: false,
      confidence: page.confidence || "MEDIUM",
      guideId: page.guide_id,
      page: page.page,
      lines: lines.length ? lines : ["HO3"],
      sourceKind: page.source_kind || "guide",
      sourceLabel: page.plain_title || "the guide",
      sourceUrl: safeHref(page.drive_link) || "",
      sourceDate: page.version_date || "",
      sender: "",
      subject: "",
      isLatest: true,
    });
    let n = 0;
    for (const rule of extracted) {
      if (!rule.conditions?.max_water_heater_age && rule.conditions?.water_heater_refer_over == null) continue;
      if (rule.status !== "live") continue;
      if (looksLikeCredential(rule.text) || looksLikeCredential(rule.quote)) continue;
      n += 1;
      const id = `whg${page.guide_id}p${page.page}${rule.line}n${n}`;
      const have = await sql(
        "select id from rules where id = $1 or (carrier_id = $2 and line = $3 and page = $4 and guide_id = $5 and status = 'live' and conditions = $6::jsonb)",
        [id, page.carrier_id, rule.line, page.page, page.guide_id, JSON.stringify(rule.conditions)],
      );
      if (have[0]) continue;
      ruleRows.push([
        id,
        page.carrier_id,
        rule.line,
        rule.ruleType,
        rule.text,
        JSON.stringify(rule.conditions),
        Boolean(rule.hard),
        rule.sourceKind,
        rule.sourceLabel,
        page.guide_id,
        page.page,
        rule.sourceUrl || "",
        page.version_date || null,
        "",
        "",
        (rule.quote || "").slice(0, 800),
        rule.confidence || "MEDIUM",
        "live",
        false,
        asDate(page.version_date),
        "guide extract",
      ]);
    }
  }
  if (!ruleRows.length) return;
  await insertChunk(
    "rules",
    ["id", "carrier_id", "line", "rule_type", "text", "conditions", "hard", "source_kind", "source_label", "guide_id", "page", "source_url", "source_date", "source_sender", "source_subject", "quote", "confidence", "status", "verify_flag", "last_verified", "verified_by"],
    ruleRows,
  );
  console.log("seed: water heater rules", ruleRows.length);
}

async function refreshCitedRules() {
  await sql("delete from rules where id like 'pbg%' or id like 'rfg%'");
  const pages = await sql(
    `select p.page, p.text, g.id as guide_id, g.lines, g.plain_title, g.version_date,
            g.drive_link, g.confidence, g.source_kind, g.carrier_id
     from guide_pages p
     join guides g on g.id = p.guide_id
     join carriers c on c.id = g.carrier_id
     where c.active = true and c.excluded = false and p.needs_check = false
       and (p.text ~* 'polybutylene|polybut|cast iron|galvanized' or (p.text ~* 'metal|shingle|tile' and p.text ~* 'year'))`,
  );
  const ruleRows = [];
  for (const page of pages) {
    const lines = Array.isArray(page.lines) ? page.lines : [];
    const extracted = extractPageRules({
      text: String(page.text || ""),
      needsCheck: false,
      confidence: page.confidence || "MEDIUM",
      guideId: page.guide_id,
      page: page.page,
      lines: lines.length ? lines : ["HO3"],
      sourceKind: page.source_kind || "guide",
      sourceLabel: page.plain_title || "the guide",
      sourceUrl: safeHref(page.drive_link) || "",
      sourceDate: page.version_date || "",
      sender: "",
      subject: "",
      isLatest: true,
    });
    let n = 0;
    for (const rule of extracted) {
      const cond = rule.conditions || {};
      const plumbing = cond.plumbing_allowed || cond.plumbing_excluded;
      const roof = cond.max_roof_age;
      if (!plumbing && !roof) continue;
      if (rule.status !== "live") continue;
      if (/solar|photovoltaic/i.test(rule.quote || "")) continue;
      if (roof && Object.values(roof).some((age) => Number(age) < 5)) continue;
      if (looksLikeCredential(rule.text) || looksLikeCredential(rule.quote)) continue;
      n += 1;
      const prefix = plumbing ? "pbg" : "rfg";
      const id = `${prefix}${page.guide_id}p${page.page}${rule.line}n${n}`;
      const have = await sql(
        "select id from rules where id = $1 or (carrier_id = $2 and line = $3 and page = $4 and guide_id = $5 and status = 'live' and conditions = $6::jsonb)",
        [id, page.carrier_id, rule.line, page.page, page.guide_id, JSON.stringify(cond)],
      );
      if (have[0]) continue;
      ruleRows.push([
        id,
        page.carrier_id,
        rule.line,
        rule.ruleType,
        rule.text,
        JSON.stringify(cond),
        Boolean(rule.hard),
        rule.sourceKind,
        rule.sourceLabel,
        page.guide_id,
        page.page,
        rule.sourceUrl || "",
        page.version_date || null,
        "",
        "",
        (rule.quote || "").slice(0, 800),
        rule.confidence || "MEDIUM",
        "live",
        false,
        asDate(page.version_date),
        "guide extract",
      ]);
    }
  }
  if (!ruleRows.length) return;
  await insertChunk(
    "rules",
    ["id", "carrier_id", "line", "rule_type", "text", "conditions", "hard", "source_kind", "source_label", "guide_id", "page", "source_url", "source_date", "source_sender", "source_subject", "quote", "confidence", "status", "verify_flag", "last_verified", "verified_by"],
    ruleRows,
  );
  console.log("seed: cited rules", ruleRows.length);
}

async function main() {
  await unhideCitizens();
  await importCitizensManual();
  await refreshWaterHeaterRules();
  await refreshCitedRules();
  const existing = await sql("select v from seed_meta where k = $1", ["version"]).catch(() => []);
  if (existing[0]?.v === VERSION) {
    console.log("seed: already loaded", VERSION);
    await closeDb();
    return;
  }
  console.log("seed: loading sources");
  const { guides, pages } = loadLibrary();
  const inventory = new Map();
  for (const row of csvObjects("data/guides_inventory.csv")) inventory.set(row.file_id, row);
  const sheet = csvObjects("data/appetite_from_logins_sheet.csv");
  const agency = JSON.parse(readFileSync("data/agency_rules_seed.json", "utf8"));

  const names = new Map();
  const addName = (name, extra = {}) => {
    if (!name) return;
    let cur = names.get(name);
    if (!cur) {
      cur = { name, aliases: new Set(), excluded: isHiddenName(name) };
      names.set(name, cur);
    }
    for (const alias of extra.aliases || []) cur.aliases.add(alias);
    if (extra.type) cur.type = extra.type;
    if (extra.submission_email) cur.submission_email = extra.submission_email;
    if (extra.excluded || isHiddenName(name)) cur.excluded = true;
  };

  for (const g of guides) {
    const shown = displayName(g.carrier);
    addName(shown, { aliases: shown === g.carrier ? [] : [g.carrier] });
  }
  addName("Frontline Commercial", { submission_email: "commercial@flhi.com" });
  addName("Selective (NFIP)", { type: "NFIP" });
  addName("SageSure");
  for (const n of NO_GUIDE) addName(n);
  for (const row of sheet) {
    const key = row.carrier_as_written.startsWith("People's Trust")
      ? "People's Trust"
      : SHEET_NAMES[row.carrier_as_written] || row.carrier_as_written;
    addName(displayName(key));
  }

  const keptIntake = await loadKeptGuides();
  console.log("seed: clearing old rows");
  await sql("delete from guide_pages");
  await sql("delete from rules");
  await sql("delete from conflicts");
  await sql("delete from guides");
  await sql("delete from carriers");
  await sql("delete from seed_meta");

  const idByName = new Map();
  for (const carrier of names.values()) {
    const type = carrier.type || TYPES[carrier.name] || "admitted";
    const rows = await sql(
      `insert into carriers (name, aliases, type, portal_url, submission_email, lines, territory, notes, active, excluded)
       values ($1,$2::jsonb,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10) returning id`,
      [
        carrier.name,
        JSON.stringify([...carrier.aliases]),
        type,
        carrier.name === "Trident" ? "https://portal.tridentreciprocal.com/" : null,
        carrier.submission_email || null,
        "[]",
        JSON.stringify(carrier.name === "Selective (NFIP)" || carrier.name === "Travelers" || carrier.name === "Stand" ? { states: ["FL"] } : {}),
        carrier.name === "Selective (NFIP)" ? "No guide is in the library. This comes from an office rule." : "",
        ACTIVE_SET.has(carrier.name),
        Boolean(carrier.excluded),
      ],
    );
    idByName.set(carrier.name, rows[0].id);
  }

  const guideMeta = guides.map((g) => {
    const shown = displayName(g.carrier);
    const inv = inventory.get(g.drive_file_id) || {};
    const lines = linesFromRaw(g.line || inv.line_guess || "");
    const date = g.date || inv.title_date || "";
    return {
      ...g,
      shown,
      lines,
      date,
      confidence: g.source_kind === "carrier_email" ? "HIGH" : confidenceFor(date, inv.age_bucket),
      isLatest: inv.is_latest_of_type === "N" ? false : inv.is_latest_of_type === "Y" ? true : null,
      plain: plainTitle(shown, lines),
    };
  });
  const freshFile = JSON.parse(readFileSync("data/fresh-guides.json", "utf8"));
  if (freshFile.link !== FRESH_LINK) throw new Error("fresh guide link text does not match");
  let freshPageId = 910001;
  for (const item of freshFile.imported || []) {
    const shown = displayName(item.carrier);
    guideMeta.push({
      id: item.id,
      shown,
      line: item.lineRaw || "HO3",
      lines: item.lines || ["HO3"],
      title: item.title,
      date: item.printedDate || "",
      rankDate: item.rankDate || "2026-12-15",
      confidence: "HIGH",
      isLatest: true,
      fresh: true,
      source_kind: "guide",
      parse_status: "ok",
      n_pages: (item.pages || []).length,
      n_needs_check: 0,
      link: FRESH_LINK,
      notes: item.notes || "",
      stale: false,
      plain: plainTitle(shown, item.lines || ["HO3"]),
    });
    for (const page of item.pages || []) {
      pages.push({
        id: freshPageId,
        guide_id: item.id,
        page: page.page,
        text: page.text,
        method: "pdf",
        ocr_conf: null,
        needs_check: 0,
        check_reason: "",
      });
      freshPageId += 1;
    }
  }
  const freshSkipped = freshFile.skipped || [];
  const aaaFile = JSON.parse(readFileSync("data/aaa-emails.json", "utf8"));
  let aaaPageId = 920001;
  for (const item of aaaFile.guides || []) {
    const shown = displayName(item.carrier);
    const ownRules = (aaaFile.rules || []).filter((rule) => rule.guideId === item.id);
    guideMeta.push({
      id: item.id,
      shown,
      line: item.lineRaw || "",
      lines: item.lines || ["HO3"],
      title: item.title,
      date: item.date || "",
      rankDate: item.date || "",
      rankExempt: true,
      skipExtract: true,
      confidence: "HIGH",
      isLatest: true,
      source_kind: "carrier_email",
      parse_status: "ok",
      n_pages: 1,
      n_needs_check: 0,
      link: item.link,
      notes: item.notes || "",
      sender: item.sender || "",
      subject: item.subject || "",
      stale: false,
      plain: item.plain || plainTitle(shown, item.lines || ["HO3"]),
    });
    pages.push({
      id: aaaPageId,
      guide_id: item.id,
      page: 1,
      text: [
        `From: ${item.sender}`,
        `Date: ${item.date}`,
        `Subject: ${item.subject}`,
        `Message: ${item.messageId}`,
        "",
        ...ownRules.map((rule) => rule.quote),
      ].join("\n"),
      method: "email",
      ocr_conf: null,
      needs_check: 0,
      check_reason: "",
    });
    aaaPageId += 1;
  }

  const newest = new Map();
  const guideRank = (g) => g.rankDate || g.date || "";
  for (const g of guideMeta) {
    if (g.rankExempt) continue;
    for (const line of g.lines.length ? g.lines : ["HO3"]) {
      const key = `${g.shown}|${line}`;
      if ((newest.get(key) || "") < guideRank(g)) newest.set(key, guideRank(g));
    }
  }
  const superseded = (g) => (g.lines.length ? g.lines : ["HO3"]).some((line) => (newest.get(`${g.shown}|${line}`) || "") > guideRank(g));

  console.log("seed: guides", guideMeta.length);
  await insertChunk(
    "guides",
    ["id", "carrier_id", "line_raw", "lines", "title", "plain_title", "version_date", "drive_file_id", "drive_link", "source_kind", "parse_status", "n_pages", "n_needs_check", "confidence", "is_latest", "stale", "notes", "folder_link", "sender", "subject"],
    guideMeta.map((g) => [
      g.id,
      idByName.get(g.shown),
      g.line || "",
      JSON.stringify(g.lines),
      g.title || "",
      g.plain,
      g.date || null,
      g.drive_file_id || null,
      g.link || null,
      g.source_kind || "guide",
      g.parse_status || "",
      g.n_pages || 0,
      g.n_needs_check || 0,
      g.confidence,
      superseded(g) ? false : g.isLatest,
      g.fresh ? false : Boolean(g.stale) || (g.date && g.date < "2024-12-15"),
      g.notes || "",
      g.folder_link || "",
      g.sender || (g.source_kind === "carrier_email" ? (g.id === 10000 ? "Trident Reciprocal, forwarded by Dan Gugino" : "Maggie Grignon") : ""),
      g.subject || (g.source_kind === "carrier_email" ? (g.title || "") : ""),
    ]),
  );

  console.log("seed: pages", pages.length);
  const pageRows = [];
  for (const p of pages) {
    const text = String(p.text || "").replace(/\u0000/g, "");
    if (!text.trim()) continue;
    pageRows.push([
      p.id,
      p.guide_id,
      p.page,
      text,
      p.method || "",
      p.ocr_conf == null || p.ocr_conf === "" ? null : Number(p.ocr_conf),
      Boolean(p.needs_check),
      p.check_reason || "",
    ]);
  }
  await insertChunk(
    "guide_pages",
    ["id", "guide_id", "page", "text", "method", "ocr_conf", "needs_check", "check_reason"],
    pageRows,
    12,
  );

  console.log("seed: extracting rules");
  const byGuide = new Map(guideMeta.map((g) => [g.id, g]));
  const ruleRows = [];
  let ruleN = 0;
  for (const p of pages) {
    const g = byGuide.get(p.guide_id);
    if (!g || g.skipExtract || isHiddenName(g.shown)) continue;
    const text = String(p.text || "");
    if (!text.trim()) continue;
    const lines = g.lines.length ? g.lines : [];
    const hasNewer = superseded(g);
    const extracted = extractPageRules({
      text,
      needsCheck: Boolean(p.needs_check),
      confidence: g.confidence,
      guideId: g.id,
      page: p.page,
      lines,
      sourceKind: g.source_kind || "guide",
      sourceLabel: g.plain,
      sourceUrl: safeHref(g.link) || "",
      sourceDate: g.date || "",
      sender: g.sender || (g.source_kind === "carrier_email" ? "the company" : ""),
      subject: g.subject || (g.source_kind === "carrier_email" ? g.title : ""),
      isLatest: hasNewer ? false : g.isLatest,
    });
    for (const rule of extracted) {
      if (looksLikeCredential(rule.text) || looksLikeCredential(rule.quote)) continue;
      ruleN += 1;
      ruleRows.push([
        `g${g.id}p${p.page}n${ruleN}`,
        idByName.get(g.shown),
        rule.line,
        rule.ruleType,
        rule.text,
        JSON.stringify(rule.conditions || {}),
        Boolean(rule.hard),
        rule.sourceKind,
        rule.sourceLabel,
        rule.guideId,
        rule.page,
        rule.sourceUrl,
        rule.sourceDate || null,
        rule.sourceSender || "",
        rule.sourceSubject || "",
        (rule.quote || "").slice(0, 800),
        rule.confidence,
        rule.status,
        false,
        rule.status === "live" ? asDate(rule.sourceDate) : null,
        rule.verifiedBy || "",
      ]);
    }
  }

  const agencyRules = [];
  for (const rule of agency.rules || []) {
    if (rule.rule_group === "AR-7" || rule.id === "AR-7-citizens-never") continue;
    const name = displayName(rule.carrier === "SageSure (commercial)" ? "SageSure" : rule.carrier === "Frontline (commercial)" ? "Frontline Commercial" : rule.carrier === "Stand" ? "Stand" : rule.carrier);
    const carrierId = idByName.get(name);
    if (!carrierId) continue;
    const email = rule.id.startsWith("DRAFT-trident");
    agencyRules.push([
      rule.id,
      carrierId,
      rule.line_of_business || rule.line || "HO3",
      rule.rule_type || "underwriting_note",
      rule.text,
      JSON.stringify(rule.structured_conditions || {}),
      Boolean(rule.hard),
      email ? "carrier_email" : "agency_rule",
      email ? "An email from the company" : "Agency rule (Bryce)",
      email ? 10000 : null,
      email ? 1 : null,
      email ? "https://mail.google.com/mail/u/?authuser=bryce@marshallig.com#all/1a266004a9917ad4" : "",
      email ? "2026-12-11" : "2026-12-14",
      email ? "Trident Reciprocal, forwarded by Dan Gugino" : "",
      email ? "Now Available: Homes Older Than 40, Older Roof Referrals & More!" : "",
      rule.text,
      email ? "HIGH" : rule.confidence || "HIGH",
      rule.status || "live",
      false,
      email ? null : "2026-12-14",
      email ? "" : "bryce@marshallig.com",
    ]);
  }

  let sheetSkipped = 0;
  const sheetRules = [];
  sheet.forEach((row, i) => {
    const blob = `${row.criterion} ${row.value}`;
    if (looksLikeCredential(blob)) {
      sheetSkipped += 1;
      return;
    }
    const rawName = row.carrier_as_written.startsWith("People's Trust")
      ? "People's Trust"
      : SHEET_NAMES[row.carrier_as_written] || row.carrier_as_written;
    const name = displayName(rawName);
    if (isHiddenName(name)) return;
    const carrierId = idByName.get(name);
    if (!carrierId) return;
    const built = sheetRule(row);
    sheetRules.push([
      `sheet${i}`,
      carrierId,
      built.line,
      built.ruleType,
      `${name}: ${row.criterion} = ${row.value}`.slice(0, 500),
      JSON.stringify(built.conditions),
      false,
      "logins_sheet",
      "An old office list",
      null,
      null,
      "",
      null,
      "",
      "",
      String(row.value || "").slice(0, 300),
      "LOW",
      "draft",
      true,
      null,
      "",
    ]);
  });

  const aaaRules = [];
  for (const rule of aaaFile.rules || []) {
    const guide = (aaaFile.guides || []).find((item) => item.id === rule.guideId);
    if (!guide) continue;
    const carrierId = idByName.get(displayName(guide.carrier));
    if (!carrierId) continue;
    aaaRules.push([
      rule.id,
      carrierId,
      rule.line || "HO3",
      rule.ruleType || "underwriting_note",
      rule.text,
      JSON.stringify(rule.conditions || {}),
      false,
      "carrier_email",
      guide.plain || "An email from the company",
      guide.id,
      1,
      guide.link,
      guide.date,
      guide.sender || "",
      guide.subject || "",
      rule.quote || "",
      "HIGH",
      "live",
      false,
      asDate(guide.date),
      "",
    ]);
  }

  console.log("seed: rules", ruleRows.length + agencyRules.length + sheetRules.length + aaaRules.length);
  const ruleCols = ["id", "carrier_id", "line", "rule_type", "text", "conditions", "hard", "source_kind", "source_label", "guide_id", "page", "source_url", "source_date", "source_sender", "source_subject", "quote", "confidence", "status", "verify_flag", "last_verified", "verified_by"];
  await insertChunk("rules", ruleCols, ruleRows, 40);
  await insertChunk("rules", ruleCols, agencyRules, 20);
  await insertChunk("rules", ruleCols, sheetRules, 40);
  await insertChunk("rules", ruleCols, aaaRules, 20);

  console.log("seed: conflicts");
  const liveNums = await sql(
    "select r.id, r.carrier_id, r.conditions, r.status, r.source_kind from rules r where r.conditions::text like '%min_coverage_a%'",
  );
  const byCarrier = new Map();
  for (const row of liveNums) {
    const list = byCarrier.get(row.carrier_id) || [];
    list.push(row);
    byCarrier.set(row.carrier_id, list);
  }
  let conflicts = 0;
  const conflictCarriers = new Set();
  for (const [carrierId, list] of byCarrier) {
    if (conflictCarriers.has(carrierId)) continue;
    const nums = list.map((row) => {
      const cond = typeof row.conditions === "string" ? JSON.parse(row.conditions) : row.conditions;
      const block = cond.min_coverage_a || {};
      return { row, values: [block.default, block.tri, ...Object.values(block.counties || {})].filter((n) => n != null) };
    }).filter((x) => x.values.length);
    for (let a = 0; a < nums.length && !conflictCarriers.has(carrierId); a++) {
      for (let b = a + 1; b < nums.length; b++) {
        const left = nums[a];
        const right = nums[b];
        if (left.row.source_kind === right.row.source_kind) continue;
        const differ = left.values.some((n) => right.values.every((m) => Math.abs(n - m) > 1000));
        if (!differ) continue;
        await sql(
          "insert into conflicts (carrier_id, field_name, summary, rule_a, rule_b, status) values ($1,$2,$3,$4,$5,$6)",
          [carrierId, "min_coverage_a", "Two sources give a different Coverage A minimum. The newer office or guide rule wins. Please check.", left.row.id, right.row.id, "open"],
        );
        conflicts += 1;
        conflictCarriers.add(carrierId);
        break;
      }
    }
  }

  const standId = idByName.get("Stand");
  if (standId && !conflictCarriers.has(standId)) {
    await sql(
      "insert into conflicts (carrier_id, field_name, summary, rule_a, rule_b, status) values ($1,$2,$3,$4,$5,$6)",
      [
        standId,
        "min_coverage_a",
        "An old Stand guide says $1,000,000 in South Florida. Our office rule says $750,000. We use $750,000.",
        "AR-5-stand-min-cova",
        "guide-2026-07-22",
        "open",
      ],
    );
    conflicts += 1;
  }

  const aaaId = idByName.get("AAA");
  for (const row of aaaFile.conflicts || []) {
    if (!aaaId) break;
    await sql(
      "insert into conflicts (carrier_id, field_name, summary, rule_a, rule_b, status) values ($1,$2,$3,$4,$5,$6)",
      [aaaId, row.field, row.summary, row.ruleA, row.ruleB, "open"],
    );
    conflicts += 1;
  }

  await restoreKeptGuides(keptIntake, idByName);
  console.log("seed: search index");
  try {
    await sql("update guide_pages set tsv = to_tsvector('simple', left(coalesce(text, ''), 100000))");
    await sql("create index if not exists guide_pages_tsv_idx on guide_pages using gin (tsv)");
  } catch (error) {
    console.log("seed: search index skipped", error.message);
  }

  const counts = await sql(`
    select
      (select count(*)::int from carriers where excluded = false) as carriers,
      (select count(*)::int from carriers where excluded = true) as hidden,
      (select count(*)::int from rules where status = 'live') as live,
      (select count(*)::int from rules where status = 'draft') as draft,
      (select count(*)::int from guides) as guides,
      (select count(*)::int from guide_pages) as pages,
      (select count(*)::int from guide_pages where needs_check) as needs_check,
      (select count(*)::int from conflicts where status = 'open') as conflicts
  `);
  const failed = guideMeta
    .filter((g) => !String(g.parse_status || "").startsWith("ok") || !g.n_pages)
    .map((g) => ({ carrier: g.shown, title: g.title, status: g.parse_status, link: g.link }));
  const review = guideMeta
    .filter((g) => g.n_needs_check > 0 || String(g.parse_status || "").includes("missing"))
    .map((g) => ({ carrier: g.shown, title: g.title, needsCheck: g.n_needs_check, status: g.parse_status }));
  const noGuide = [...names.keys()].filter((name) => !isHiddenName(name) && !guideMeta.some((g) => g.shown === name));
  const summary = {
    version: VERSION,
    ...counts[0],
    sheetSkipped,
    failed,
    reviewCount: review.length,
    review,
    carriersWithoutGuide: noGuide.sort(),
    freshImported: guideMeta.filter((g) => g.fresh).map((g) => ({
      carrier: g.shown,
      title: g.title,
      printedDate: g.date,
      pages: g.n_pages,
      link: FRESH_LINK,
    })),
    freshSkipped,
    carrierEmails: (aaaFile.guides || []).map((item) => ({
      carrier: item.carrier,
      subject: item.subject,
      date: item.date,
      sender: item.sender,
      messageId: item.messageId,
    })),
  };
  await sql("insert into seed_meta (k, v) values ($1, $2)", ["version", VERSION]);
  await sql("insert into seed_meta (k, v) values ($1, $2)", ["summary", JSON.stringify(summary)]);
  await writeFile("data/seed-report.json", JSON.stringify(summary, null, 2));
  console.log("seed: done", counts[0], "failed", failed.length, "review", review.length, "no guide", noGuide.length, "fresh", (freshFile.imported || []).length, "skipped", freshSkipped.length);
  await closeDb();
}

function sheetRule(row) {
  const crit = row.criterion || "";
  const value = row.value || "";
  const yes = /^(yes|y)$/i.test(value.trim());
  const no = /^(no|n)$/i.test(value.trim());
  let line = "HO3";
  let ruleType = "underwriting_note";
  const conditions = {};
  if (/^DP-?3$/i.test(crit)) line = "DP3";
  else if (/HO-?6/i.test(crit)) line = "HO6";
  else if (/HO-?4/i.test(crit)) line = "HO4";
  else if (/flood/i.test(crit)) line = "flood";
  if (/^(DP-?3|HO-?6|HO-?4)$/i.test(crit) && yes) ruleType = "appetite_yes";
  if (/^(DP-?3|HO-?6|HO-?4)$/i.test(crit) && no) ruleType = "appetite_no";
  const money = value.match(/([\d,]{5,})/);
  if (money && /min|tri-county min|coveage|coverage/i.test(crit)) {
    const n = Number(money[1].replace(/,/g, ""));
    if (/tri-county/i.test(crit)) {
      conditions.min_coverage_a = { tri: n, counties: { "Miami-Dade": n, Broward: n, "Palm Beach": n } };
    } else conditions.min_coverage_a = { default: n };
    ruleType = "eligibility_requirement";
  }
  return { line, ruleType, conditions };
}

main().catch(async (error) => {
  console.error(error);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
