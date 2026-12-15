import { STRINGS } from "./copy.mjs";
import { sql } from "./db.mjs";
import { parseFacts, significantTerms, solarRoofHits } from "./facts.mjs";
import { judgeAll, summarizeGroups } from "./evaluate.mjs";
import { asObj, citationLine, confidenceWords, isHiddenName, money, minCoverage, plainDate, safeHref, scrubLog, scrubText } from "./format.mjs";

let cache = null;
let cacheAt = 0;

export function clearEngineCache() {
  cache = null;
  cacheAt = 0;
}

async function loadBundle() {
  if (cache && Date.now() - cacheAt < 1500) return cache;
  const carrierRows = await sql(
    "select id, name, aliases, type, portal_url, wholesaler_name, submission_email, lines, territory, notes, active from carriers where excluded = false and active = true",
  );
  const ruleRows = await sql(
    "select r.* from rules r join carriers c on c.id = r.carrier_id where c.excluded = false and c.active = true",
  );
  const guideRows = await sql(
    "select g.id, g.carrier_id, g.lines, g.plain_title, g.title, g.version_date, g.drive_link, g.confidence, g.parse_status, g.n_needs_check, g.n_pages, g.source_kind from guides g join carriers c on c.id = g.carrier_id where c.excluded = false",
  );
  const conflictRows = await sql(
    "select carrier_id, summary from conflicts where status = 'open'",
  );
  const byId = new Map();
  for (const row of carrierRows) {
    if (isHiddenName(row.name)) continue;
    byId.set(row.id, {
      id: row.id,
      name: row.name,
      aliases: asList(row.aliases),
      type: row.type,
      portalUrl: row.portal_url || "",
      wholesaler: row.wholesaler_name || "",
      submissionEmail: row.submission_email || "",
      lines: asList(row.lines),
      territory: asObj(row.territory),
      notes: scrubText(row.notes || ""),
      active: true,
      rules: [],
      guides: [],
      conflict: false,
      conflictSummary: "",
    });
  }
  for (const row of ruleRows) {
    const carrier = byId.get(row.carrier_id);
    if (!carrier || isHiddenName(row.text)) continue;
    carrier.rules.push({
      ...row,
      conditions: asObj(row.conditions),
      ruleType: row.rule_type,
      sourceUrl: row.source_url || "",
      sourceDate: row.source_date || "",
      sourceLabel: row.source_label || "",
      sourceKind: row.source_kind,
      lastVerified: row.last_verified,
    });
  }
  for (const row of guideRows) {
    const carrier = byId.get(row.carrier_id);
    if (!carrier) continue;
    carrier.guides.push({
      id: row.id,
      lines: asList(row.lines),
      plainTitle: row.plain_title || row.title,
      title: row.title,
      date: row.version_date,
      url: row.drive_link || "",
      confidence: row.confidence,
      parseStatus: row.parse_status,
      needsCheck: row.n_needs_check,
      pages: row.n_pages,
      sourceKind: row.source_kind,
    });
  }
  for (const row of conflictRows) {
    const carrier = byId.get(row.carrier_id);
    if (!carrier) continue;
    carrier.conflict = true;
    carrier.conflictSummary = scrubText(row.summary || "");
  }
  cache = [...byId.values()];
  cacheAt = Date.now();
  return cache;
}

function asList(v) {
  if (Array.isArray(v)) return v;
  if (v == null) return [];
  if (typeof v === "object") return v;
  try {
    const parsed = JSON.parse(v);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function carrierNames() {
  const all = await loadBundle();
  return all.map((c) => ({ name: c.name, aliases: c.aliases }));
}

export async function evaluateRisk(flat, scope = "full") {
  const all = await loadBundle();
  return judgeAll(all, flat, scope);
}

export async function runFind(merged, options = {}) {
  let all = await loadBundle();
  if (options.liveOnly) all = liveCopy(all);
  const flat = {
    ...merged.input,
    factKeys: merged.factKeys,
    asked: merged.asked,
    carrierName: merged.carrierName,
  };
  const groups = judgeAll(all, flat, merged.scope || "full");
  const banner = summarizeGroups(groups, flat);
  return { groups, banner, parsed: merged };
}

function aaaTopic(question) {
  const q = String(question || "");
  if (/shutter|impact[- ]resistant window|impact window/i.test(q)) return "shutters";
  if (/wind[- ]mit|fbc roof|florida building code/i.test(q)) return "fbc";
  if (/wind[- ]ineligible|ineligible zip|zip code list/i.test(q)) return "zip";
  if (/aerial/i.test(q)) return "aerial";
  if (/high[- ]value/i.test(q)) return "high-value";
  if (/central (station )?alarm|burglar and fire alarm|central reporting/i.test(q)) return "alarm";
  if (/(seasonal|secondary)/i.test(q) && /primary/i.test(q)) return "seasonal";
  if (/10\/20|bodily injury/i.test(q)) return "bi";
  if (/at-fault/i.test(q) || (/incident/i.test(q) && /\b(auto|driver|aaa)\b/i.test(q))) return "incidents";
  return "";
}

function directCarrierTopic(all, topic) {
  const hits = [];
  for (const carrier of all) {
    if (isHiddenName(carrier.name)) continue;
    for (const rule of carrier.rules || []) {
      const conditions = asObj(rule.conditions);
      if (rule.status !== "live" || conditions.topic !== topic) continue;
      hits.push(rule);
    }
  }
  hits.sort((a, b) => String(b.source_date || b.sourceDate || "").localeCompare(String(a.source_date || a.sourceDate || "")));
  const rule = hits[0];
  if (!rule) return null;
  const cite = citationLine({
    sourceKind: rule.source_kind || rule.sourceKind,
    sourceDate: rule.source_date || rule.sourceDate,
    sourceSender: rule.source_sender || rule.sourceSender,
    sourceSubject: rule.source_subject || rule.sourceSubject,
    sourceUrl: rule.source_url || rule.sourceUrl,
    quote: rule.quote,
    sourceLabel: rule.source_label || rule.sourceLabel,
    page: rule.page,
    status: rule.status,
    confidence: rule.confidence,
  });
  return {
    text: `${rule.text}\n\n${cite}`,
    groups: emptyGroups(),
    banner: [],
    fallback: false,
    direct: true,
  };
}

function liveCopy(all) {
  return all.map((carrier) => ({
    ...carrier,
    rules: (carrier.rules || []).filter((rule) => rule.status === "live"),
  }));
}

export async function answerQuestion(question, options = {}) {
  const liveOnly = options.liveOnly === true;
  let all = await loadBundle();
  if (liveOnly) all = liveCopy(all);
  const names = all.map((c) => ({ name: c.name, aliases: c.aliases }));
  const parsed = parseFacts(question, names);
  parsed.scope = "stated";
  if (parsed.input.coverageA == null) {
    const topic = aaaTopic(question);
    if (topic) {
      const direct = directCarrierTopic(all, topic);
      if (direct) return { ...direct, parsed };
    }
  }
  if (parsed.input.roofProduct && parsed.factKeys.every((key) => key === "roofProduct")) {
    const solar = await answerSolarRoof(liveOnly);
    return solar ? { ...solar, parsed } : fallback();
  }
  if (parsed.intent === "min_cov") return directMin(all, parsed);
  if (parsed.intent === "appetite" || parsed.intent === "who") {
    const flat = { ...parsed.input, factKeys: parsed.factKeys, asked: parsed.asked, carrierName: parsed.carrierName };
    const groups = judgeAll(all, flat, "stated");
    const banner = summarizeGroups(groups, flat);
    const text = renderGroups(groups, banner, parsed);
    if (!text.trim()) return fallback();
    return { text, groups, banner, fallback: false, parsed };
  }
  const hits = await retrieve(question, liveOnly);
  if (!hits.length) return fallback();
  return { text: renderHits(hits), groups: emptyGroups(), banner: [], fallback: false, parsed, hits };
}

function directMin(all, parsed) {
  const wanted = parsed.carrierName;
  const carriers = all.filter((c) => !wanted || c.name.toLowerCase() === wanted.toLowerCase());
  let best = null;
  for (const carrier of carriers) {
    for (const rule of carrier.rules) {
      if (rule.status !== "live" || !asObj(rule.conditions).min_coverage_a) continue;
      const stamped = { ...rule, carrier: carrier.name, conditions: asObj(rule.conditions) };
      if (!best || String(stamped.sourceDate || "") > String(best.sourceDate || "")) best = stamped;
    }
  }
  if (!best) return fallback();
  const cond = asObj(best.conditions);
  const county = parsed.input.county;
  const min = minCoverage(cond, county, parsed.input.triCounty);
  let sentence;
  if (min != null && (county || parsed.input.triCounty)) {
    const place = county || "Miami-Dade, Broward, and Palm Beach";
    sentence = `${best.carrier} needs Coverage A of at least ${money(min)} in ${place}. ${STRINGS.coverageGloss}`;
  } else if (cond.min_coverage_a?.tri && cond.min_coverage_a?.default) {
    sentence = `${best.carrier} needs Coverage A of at least ${money(cond.min_coverage_a.tri)} in Miami-Dade, Broward, and Palm Beach. In the rest of Florida it is ${money(cond.min_coverage_a.default)}. ${STRINGS.coverageGloss}`;
  } else if (min != null) {
    sentence = `${best.carrier} needs Coverage A of at least ${money(min)}. ${STRINGS.coverageGloss}`;
  } else return fallback();
  const text = `${sentence}\n\n${citationLine(best)}\n${STRINGS.officeGloss}`;
  return { text, groups: emptyGroups(), banner: [], fallback: false, parsed, direct: true };
}

function renderGroups(groups, banner, parsed) {
  const chunks = [];
  if (parsed.intent === "appetite") {
    const card = groups.no[0] || groups.yes[0] || groups.maybe[0];
    if (!card) return "";
    const head = card.bucket === "no" ? STRINGS.no : card.bucket === "yes" ? STRINGS.yes : STRINGS.maybe;
    const body = card.reasons.map((r) => r.sentence).filter(Boolean).join(" ");
    const from = card.reasons.map((r) => r.from).filter(Boolean)[0] || "";
    return [head, body, from, card.bucket === "no" && /bop/i.test(body) ? "" : ""].filter(Boolean).join("\n\n");
  }
  if (banner.length) chunks.push(banner.join(" "));
  chunks.push(renderBucket(STRINGS.yes, groups.yes));
  chunks.push(renderBucket(STRINGS.maybe, groups.maybe));
  chunks.push(renderBucket(STRINGS.no, groups.no));
  return chunks.filter(Boolean).join("\n\n");
}

function renderBucket(title, cards) {
  if (!cards.length) return `${title}\nNone.`;
  const real = cards.filter((c) => !c.silent && !c.sheetOnly);
  const silent = cards.filter((c) => c.silent);
  const sheet = cards.filter((c) => c.sheetOnly);
  const lines = [title];
  for (const card of real.slice(0, 40)) {
    lines.push(cardBlock(card));
  }
  if (real.length > 40) lines.push(`And ${real.length - 40} more.`);
  if (sheet.length) {
    lines.push(`${STRINGS.sheetOnly} ${sheet.map((c) => c.name).join(", ")}.`);
  }
  if (silent.length) {
    lines.push(`${STRINGS.guideSilent} ${silent.slice(0, 30).map((c) => c.name).join(", ")}${silent.length > 30 ? `, and ${silent.length - 30} more` : ""}.`);
  }
  return lines.join("\n");
}

function cardBlock(card) {
  const reasons = card.reasons.map((r) => r.sentence).filter(Boolean).join(" ");
  const from = [...new Set(card.reasons.map((r) => r.from).filter(Boolean))].join(" ");
  const verify = card.verify ? STRINGS.conflictNote : "";
  return [card.name + ".", reasons, from, verify].filter(Boolean).join(" ");
}

function renderHits(hits) {
  const lines = [STRINGS.maybe, "We found these words in a guide. Please read them."];
  for (const hit of hits.slice(0, 8)) {
    lines.push(`${hit.carrier}. ${hit.quote}`);
    lines.push(`From: ${hit.title}, ${plainDate(hit.date)}, page ${hit.page}.`);
  }
  return lines.join("\n");
}

async function retrieve(question, liveOnly = false) {
  const terms = significantTerms(question);
  if (terms.length < 2) return [];
  let rows = [];
  try {
    rows = await sql(
      `select p.page, p.text, g.plain_title, g.version_date, g.drive_link, c.name
       from guide_pages p
       join guides g on g.id = p.guide_id
       join carriers c on c.id = g.carrier_id
       where c.excluded = false and c.active = true and p.needs_check = false
         and p.tsv @@ plainto_tsquery('simple', $1)
       limit 40`,
      [terms.join(" ")],
    );
  } catch {
    rows = [];
  }
  if (!rows.length) {
    rows = await sql(
      `select p.page, p.text, g.plain_title, g.version_date, g.drive_link, c.name
       from guide_pages p
       join guides g on g.id = p.guide_id
       join carriers c on c.id = g.carrier_id
       where c.excluded = false and c.active = true and p.needs_check = false
         and p.text ilike $1
       limit 40`,
      ["%" + terms[0] + "%"],
    );
  }
  const hits = [];
  for (const row of rows) {
    if (isHiddenName(row.name)) continue;
    for (const line of String(row.text || "").split(/\n+/)) {
      const low = line.toLowerCase();
      if (terms.every((t) => low.includes(t)) && !/\bcitizens\b/i.test(line)) {
        hits.push({
          carrier: row.name,
          quote: liveOnly ? "" : scrubText(line).slice(0, 280),
          title: row.plain_title,
          date: row.version_date,
          page: row.page,
          url: liveOnly ? "" : row.drive_link,
        });
        break;
      }
    }
  }
  return hits;
}

async function answerSolarRoof(liveOnly = false) {
  const rows = await sql(
    `select p.page, p.text, p.needs_check, g.plain_title, g.version_date, g.drive_link, c.name
     from guide_pages p
     join guides g on g.id = p.guide_id
     join carriers c on c.id = g.carrier_id
     where c.excluded = false and c.active = true
       and (p.text ilike $1 or p.text ilike $2 or p.text ilike $3 or p.text ilike $4 or p.text ilike $5)`,
    ["%tesla%", "%telsa%", "%solar roof%", "%solar shingle%", "%solar tile%"],
  );
  const byCarrier = new Map();
  for (const row of rows) {
    if (isHiddenName(row.name)) continue;
    if (liveOnly && row.needs_check) continue;
    const hits = solarRoofHits(row.text).map((hit) => ({
      ...hit,
      carrier: row.name,
      title: row.plain_title,
      date: row.version_date || "",
      page: row.page,
      url: row.drive_link || "",
      needsCheck: Boolean(row.needs_check),
    }));
    if (!hits.length) continue;
    const list = byCarrier.get(row.name) || [];
    list.push(...hits);
    byCarrier.set(row.name, list);
  }
  const cards = [];
  for (const hits of byCarrier.values()) {
    const picked = pickSolarHit(hits);
    if (!picked) continue;
    cards.push(solarCard(picked));
  }
  if (!cards.length) return null;
  const groups = {
    yes: cards.filter((c) => c.bucket === "yes").sort((a, b) => a.name.localeCompare(b.name)),
    maybe: cards.filter((c) => c.bucket === "maybe").sort((a, b) => a.name.localeCompare(b.name)),
    no: cards.filter((c) => c.bucket === "no").sort((a, b) => a.name.localeCompare(b.name)),
  };
  const banner = [STRINGS.teslaBanner];
  return { text: renderGroups(groups, banner, { intent: "who" }), groups, banner, fallback: false };
}

function pickSolarHit(hits) {
  const checked = hits.filter((hit) => !hit.needsCheck && hit.verdict !== "mention");
  const pool = checked.length
    ? checked
    : hits.filter((hit) => hit.verdict !== "mention" || /\b(tesla|telsa)\b/i.test(hit.blob));
  if (!pool.length) return null;
  const rank = { no: 4, yes: 3, maybe: 2, mention: 1 };
  pool.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (rank[b.verdict] || 0) - (rank[a.verdict] || 0));
  return pool[0];
}

function solarCard(hit) {
  const unchecked = hit.needsCheck;
  const bucket = unchecked ? "maybe" : hit.verdict === "no" ? "no" : hit.verdict === "yes" ? "yes" : "maybe";
  const when = plainDate(hit.date);
  const where = when && hit.page ? ` See the ${when} guide, page ${hit.page}.` : hit.page ? ` See page ${hit.page}.` : "";
  const sentence = (unchecked
    ? STRINGS.teslaUnchecked
    : hit.verdict === "no"
      ? STRINGS.teslaNo
      : hit.verdict === "yes"
        ? STRINGS.teslaYes
        : hit.verdict === "maybe"
          ? STRINGS.teslaAsk
          : STRINGS.teslaNamed) + where;
  const rule = {
    sourceKind: "guide",
    sourceLabel: hit.title || "the guide",
    sourceDate: hit.date,
    page: hit.page,
    status: unchecked ? "draft" : "live",
    confidence: hit.date >= "2024-12-15" ? "HIGH" : "MEDIUM",
  };
  return {
    id: hit.carrier,
    name: hit.carrier,
    bucket,
    reasons: [{
      effect: bucket === "no" ? "fail" : bucket === "yes" ? "pass" : "soft",
      field: "roof",
      sentence,
      from: citationLine(rule),
      url: safeHref(hit.url) || "",
      confidence: confidenceWords(rule),
      ruleId: "",
      status: rule.status,
      sourceKind: "guide",
    }],
    confidence: rule.confidence,
    confidenceWords: confidenceWords(rule),
    portal: "",
    email: "",
    docs: [],
    verify: false,
    passCount: bucket === "yes" ? 1 : 0,
    sheetOnly: false,
    silent: false,
  };
}

function fallback() {
  return { text: STRINGS.fallback, groups: emptyGroups(), banner: [], fallback: true };
}

function emptyGroups() {
  return { yes: [], maybe: [], no: [] };
}

export async function listCarriers({ includeInactive = false } = {}) {
  const active = await loadBundle();
  if (!includeInactive) return active;
  const rows = await sql(
    `select c.id, c.name, c.type,
      (select count(*)::int from guides g where g.carrier_id = c.id) as guides,
      (select count(*)::int from rules r where r.carrier_id = c.id and r.status = 'live') as rules
     from carriers c
     where c.excluded = false and c.active = false
     order by c.name`,
  );
  const hidden = rows.filter((row) => !isHiddenName(row.name)).map((row) => ({
    id: row.id,
    name: row.name,
    type: row.type,
    active: false,
    guides: Array.from({ length: Number(row.guides) || 0 }),
    rules: Array.from({ length: Number(row.rules) || 0 }, () => ({ status: "live" })),
  }));
  return [...active, ...hidden].sort((a, b) => a.name.localeCompare(b.name));
}

export async function getCarrier(id, options = {}) {
  const all = await loadBundle();
  const hit = all.find((c) => String(c.id) === String(id));
  if (hit) return hit;
  if (!options.includeInactive) return null;
  const rows = await sql(
    "select id, name, aliases, type, portal_url, wholesaler_name, submission_email, lines, territory, notes, active, excluded from carriers where id = $1",
    [id],
  );
  const row = rows[0];
  if (!row || row.excluded || isHiddenName(row.name)) return null;
  const ruleRows = await sql("select * from rules where carrier_id = $1", [row.id]);
  const guideRows = await sql(
    "select id, carrier_id, lines, plain_title, title, version_date, drive_link, confidence, parse_status, n_needs_check, n_pages, source_kind from guides where carrier_id = $1",
    [row.id],
  );
  return {
    id: row.id,
    name: row.name,
    aliases: asList(row.aliases),
    type: row.type,
    portalUrl: row.portal_url || "",
    wholesaler: row.wholesaler_name || "",
    submissionEmail: row.submission_email || "",
    lines: asList(row.lines),
    territory: asObj(row.territory),
    notes: scrubText(row.notes || ""),
    active: row.active !== false,
    rules: ruleRows.filter((rule) => !isHiddenName(rule.text)).map((rule) => ({
      ...rule,
      conditions: asObj(rule.conditions),
      ruleType: rule.rule_type,
      sourceUrl: rule.source_url || "",
      sourceDate: rule.source_date || "",
      sourceLabel: rule.source_label || "",
      sourceKind: rule.source_kind,
    })),
    guides: guideRows.map((guide) => ({
      id: guide.id,
      lines: asList(guide.lines),
      plainTitle: guide.plain_title || guide.title,
      title: guide.title,
      date: guide.version_date,
      url: guide.drive_link || "",
      confidence: guide.confidence,
      parseStatus: guide.parse_status,
      needsCheck: guide.n_needs_check,
      pages: guide.n_pages,
      sourceKind: guide.source_kind,
    })),
    conflict: false,
    conflictSummary: "",
  };
}

export async function gridModel() {
  const all = await loadBundle();
  const lines = [];
  const seen = new Set();
  for (const c of all) {
    for (const rule of c.rules) {
      if (rule.status !== "live") continue;
      if (!seen.has(rule.line)) {
        seen.add(rule.line);
        lines.push(rule.line);
      }
    }
  }
  lines.sort();
  const cells = {};
  for (const c of all) {
    cells[c.id] = {};
    for (const line of lines) {
      const rules = c.rules.filter((r) => r.status === "live" && r.line === line);
      const no = rules.find((r) => r.ruleType === "appetite_no");
      const yes = rules.find((r) => r.ruleType === "appetite_yes");
      const cond = rules.find((r) => r.ruleType === "eligibility_requirement" || r.ruleType === "limit");
      if (no) cells[c.id][line] = { mark: "No", text: no.text };
      else if (cond) cells[c.id][line] = { mark: "Check", text: cond.text };
      else if (yes) cells[c.id][line] = { mark: "Yes", text: yes.text };
    }
  }
  const used = all.filter((c) => lines.some((line) => cells[c.id][line]));
  return { lines, carriers: used, cells };
}

export async function logQuestion(viewer, question, answer) {
  if (!viewer || viewer.stage === "preview") return null;
  const q = scrubLog(question).slice(0, 2000);
  const a = String(answer || "").slice(0, 8000);
  const rows = await sql(
    "insert into question_log (question, answer, agent_email, agent_sub) values ($1, $2, $3, $4) returning id",
    [q, a, viewer.email, viewer.sub],
  );
  clearEngineCache();
  return rows[0]?.id || null;
}

export async function ownLogId(viewer, id) {
  const n = Number(id);
  if (!viewer || !Number.isInteger(n) || n <= 0) return null;
  const rows = await sql("select id from question_log where id = $1 and agent_email = $2", [n, viewer.email]);
  return rows[0]?.id || null;
}

export { STRINGS };
