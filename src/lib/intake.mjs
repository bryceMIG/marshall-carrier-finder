import { LINE_CHOICES, MORE_LINES } from "./copy.mjs";
import { extractPageRules, linesFromRaw } from "./extract.mjs";
import { isHiddenName, looksLikeCredential, plainDate } from "./format.mjs";

export const CARRIER_LINES = [...LINE_CHOICES, ...MORE_LINES].map((line) => line.id);

const NAME_DROP = new Set(["the", "and", "of", "insurance", "ins", "company", "co", "inc", "llc", "corp"]);

const FIELD_KEYS = [
  "max_roof_age",
  "max_roof_age_any",
  "min_coverage_a",
  "min_year_built",
  "max_water_heater_age",
  "water_heater_refer_over",
  "prior_insurance",
  "occupancy_excluded",
  "occupancy_allowed",
  "wiring_excluded",
  "plumbing_excluded",
  "panel_excluded",
  "hazards_excluded",
  "max_prior_claims",
  "bind_max",
  "eligible_max",
  "central_alarm_above",
  "seasonal_primary_ok",
];

export function ruleFieldKey(rule) {
  const c = rule.conditions || {};
  const keys = FIELD_KEYS.filter((key) => c[key] != null);
  if (!keys.length) return "";
  return `${rule.line}|${keys.join("|")}`;
}

export function pairWithCurrent(drafts, current) {
  return drafts.map((draft) => {
    const key = ruleFieldKey(draft);
    const matches = (current || []).filter((rule) => rule.status === "live" && key && ruleFieldKey(rule) === key);
    matches.sort((a, b) => String(b.source_date || b.sourceDate || "").localeCompare(String(a.source_date || a.sourceDate || "")));
    return { draft, old: matches[0] || null };
  });
}

export function withOlderNote(text, old) {
  if (!old?.text) return text;
  if (String(old.text).trim() === String(text || "").trim()) return text;
  const when = plainDate(old.source_date || old.sourceDate) || "an earlier date";
  const said = String(old.text).replace(/\s+/g, " ").slice(0, 180);
  const note = `An older guide from ${when} said: ${said} We use the newer one.`;
  if (String(text).includes("We use the newer one.")) return text;
  return `${text} ${note}`.trim();
}

export function cleanCarrierLines(lines) {
  const allow = new Set(CARRIER_LINES);
  const out = [];
  for (const line of lines || []) {
    const id = String(line || "").trim();
    if (allow.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

export function nameKey(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((word) => word && !NAME_DROP.has(word))
    .join(" ");
}

export function findCloseCarrier(name, carriers) {
  if (/\bcitizens?\b/i.test(String(name || "")) || isHiddenName(name)) return { error: "hidden" };
  const key = nameKey(name);
  if (key.length < 2) return { error: "name" };
  const hits = [];
  for (const carrier of carriers || []) {
    const labels = [carrier.name, ...(listOf(carrier.aliases))];
    for (const label of labels) {
      if (!label || isHiddenName(label) || /\bcitizens?\b/i.test(label)) continue;
      if (namesClose(key, nameKey(label))) hits.push(carrier.name);
    }
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a.localeCompare(b));
  if (isHiddenName(hits[0])) return { error: "hidden" };
  return { error: "dup", match: hits[0] };
}

function listOf(value) {
  if (Array.isArray(value)) return value;
  if (value == null || value === "") return [];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function namesClose(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const left = a.split(" ").filter((word) => word.length >= 4);
  const right = b.split(" ").filter((word) => word.length >= 4);
  if (left.length && left.every((word) => right.includes(word))) return true;
  if (right.length && right.every((word) => left.includes(word))) return true;
  if (a.length >= 5 && b.length >= 5 && Math.abs(a.length - b.length) <= 2 && editDistance(a, b) <= 2) return true;
  return false;
}

function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const next = a[i - 1] === b[j - 1] ? prev : Math.min(prev, row[j - 1], row[j]) + 1;
      prev = row[j];
      row[j] = next;
    }
  }
  return row[b.length];
}

export function linesForGuide(blob) {
  const found = linesFromRaw(blob);
  return found.length ? found : ["HO3"];
}

export function draftRulesFromPages({ pages, lines, date, kind, sender, subject, label, guideId }) {
  const rules = [];
  for (const page of pages) {
    if (!page.text || page.text.length < 40) continue;
    const extracted = extractPageRules({
      text: page.text,
      needsCheck: false,
      confidence: "HIGH",
      guideId,
      page: page.page,
      lines,
      sourceKind: kind === "email" ? "carrier_email" : "guide",
      sourceLabel: label,
      sourceUrl: "",
      sourceDate: date,
      sender: sender || "",
      subject: subject || "",
      isLatest: false,
    });
    for (const rule of extracted) {
      if (looksLikeCredential(rule.text) || looksLikeCredential(rule.quote)) continue;
      rules.push({ ...rule, status: "draft", verifiedBy: "", lastVerified: null });
    }
  }
  return rules;
}
