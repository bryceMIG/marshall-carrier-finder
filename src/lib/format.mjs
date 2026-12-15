import { STRINGS } from "./copy.mjs";

export const TRI = new Set(["Miami-Dade", "Broward", "Palm Beach"]);

export function money(n) {
  const v = Math.round(Number(n) || 0);
  return "$" + v.toLocaleString("en-US");
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function plainDate(iso) {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!m) return String(iso);
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return String(iso);
  return `${month} ${Number(m[3])}, ${m[1]}`;
}

export function safeHref(url) {
  if (!url) return "";
  try {
    const u = new URL(String(url));
    if (u.protocol === "https:" || u.protocol === "http:") return u.href;
  } catch {
    return "";
  }
  return "";
}

export function scrubText(text) {
  if (!text) return "";
  return String(text)
    .split(/\n+/)
    .map((line) =>
      line
        .split(/(?<=[.!?])\s+/)
        .filter((s) => !/\bcitizens\b/i.test(s))
        .join(" "),
    )
    .filter((s) => s && !/\bcitizens\b/i.test(s))
    .join("\n");
}

export function scrubLog(text) {
  return String(text || "")
    .replace(
      /\b\d{1,6}\s+[A-Za-z0-9.]+\s+(?:lane|street|st|ave|avenue|road|rd|blvd|drive|dr|court|ct|way|circle|cir)\b/gi,
      "[address removed]",
    )
    .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g, "[phone removed]")
    .replace(/\b[A-Z0-9._%+-]+@(?!marshallig\.com\b)[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email removed]")
    .replace(/\bpolicy\s*(?:number|#|no\.?)?\s*[:#]?\s*[A-Z0-9-]{5,}\b/gi, "[policy removed]");
}

export const CREDENTIAL_RES = [
  /password\s*[:=]\s*\S+/i,
  /passwd\s*[:=]\s*\S+/i,
  /\bpwd\s*[:=]\s*\S+/i,
  /username\s*[:=]\s*\S+/i,
  /\bapi[_-]?key\s*[:=]\s*\S+/i,
  /\bsecret\s*[:=]\s*\S+/i,
];

export function looksLikeCredential(text) {
  const s = String(text || "");
  return CREDENTIAL_RES.some((re) => re.test(s));
}

export function isHiddenName(name) {
  return /\bcitizens\b/i.test(String(name || ""));
}

export function confidenceWords(rule) {
  if (!rule) return STRINGS.notChecked;
  if (rule.status === "draft") return STRINGS.notChecked;
  if (rule.confidence === "LOW" || rule.sourceKind === "logins_sheet") return STRINGS.notSureList;
  if (rule.confidence === "MEDIUM") return STRINGS.prettySure;
  if (rule.sourceKind === "agency_rule") return STRINGS.sureOffice;
  if (rule.sourceKind === "carrier_email") return STRINGS.sureEmail;
  return STRINGS.sureGuide;
}

export function citationLine(rule) {
  if (!rule) return "";
  if (rule.sourceKind === "agency_rule") {
    const when = plainDate(rule.sourceDate || rule.lastVerified);
    return `From: Agency rule (Bryce)${when ? `, checked ${when}` : ""}.`;
  }
  if (rule.sourceKind === "carrier_email") {
    const when = plainDate(rule.sourceDate);
    const who = rule.sourceSender || "the company";
    const subject = rule.sourceSubject ? ` Subject: ${rule.sourceSubject}.` : "";
    const mid = messageId(rule.sourceUrl);
    const msg = mid ? ` Message ${mid}.` : "";
    const quote = rule.quote ? ` Quote: ${rule.quote}` : "";
    return scrubCarrierName(`From: ${who}${when ? `, ${when}` : ""}.${subject}${msg}${quote}`);
  }
  if (rule.sourceKind === "logins_sheet") return "From: An old office list. Check this first.";
  const when = plainDate(rule.sourceDate);
  const page = rule.page ? `, page ${rule.page}` : "";
  const name = rule.sourceLabel || "the guide";
  return `From: ${name}${when ? `, ${when}` : ""}${page}.`;
}

function messageId(url) {
  const match = String(url || "").match(/([0-9a-f]{12,})(?:\?|$)/i);
  return match ? match[1] : "";
}

function scrubCarrierName(text) {
  return String(text || "")
    .replace(/\bcitizens\s+wind pool\b/gi, "wind pool")
    .replace(/\bcitizens\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;])/g, "$1")
    .trim();
}

export function asObj(v) {
  if (v == null) return {};
  if (typeof v === "object") return v;
  try {
    return JSON.parse(v);
  } catch {
    return {};
  }
}

export function roofLimit(map, type) {
  if (!map || typeof map !== "object") return null;
  if (type === "architectural") return num(map.architectural ?? map.shingle);
  if (type === "3tab") return num(map["3tab"] ?? map.shingle);
  if (type === "shingle") return num(map.shingle ?? map["3tab"] ?? map.architectural);
  return num(map[type]);
}

function num(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export const ROOF_WORD = {
  shingle: "shingle",
  architectural: "architectural shingle",
  "3tab": "3-tab shingle",
  tile: "tile",
  metal: "metal",
  flat: "flat",
  wood: "wood shake",
  slate: "slate",
};

export function minCoverage(cond, county, triCounty) {
  const block = cond?.min_coverage_a;
  if (!block) return null;
  if (county && block.counties && block.counties[county] != null) return Number(block.counties[county]);
  if ((triCounty || (county && TRI.has(county))) && block.tri != null) return Number(block.tri);
  if (block.default != null) return Number(block.default);
  return null;
}
