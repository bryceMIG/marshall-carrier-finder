import { extractPageRules, linesFromRaw } from "./extract.mjs";
import { looksLikeCredential, plainDate } from "./format.mjs";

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
