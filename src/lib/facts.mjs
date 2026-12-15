import { COUNTIES } from "./copy.mjs";

const LINE_PATTERNS = [
  ["flood", /\bflood\b/i],
  ["DP3", /\bdp[-\s]?3\b|\brental house\b/i],
  ["DP1", /\bdp[-\s]?1\b/i],
  ["HO6", /\bho[-\s]?6\b|\bcondo\b/i],
  ["HO5", /\bho[-\s]?5\b/i],
  ["HO4", /\bho[-\s]?4\b|\brenters\b/i],
  ["HO3", /\bho[-\s]?3\b|\bhomeowners?\b/i],
  ["wind-only", /\bwind[-\s]?only\b/i],
  ["BOP", /\bbop\b|\bbusiness package\b/i],
  ["GL", /\bgeneral liability\b|\bgl\b/i],
  ["liquor", /\bliquor\b/i],
  ["commercial property", /\bcommercial property\b|\bbusiness building\b/i],
  ["commercial auto", /\bcommercial auto\b|\bwork trucks?\b/i],
  ["personal auto", /\bpersonal auto\b|\bfamily car\b/i],
  ["umbrella (personal/commercial)", /\bumbrella\b/i],
  ["WC", /\bworkers?\s*comp\b|\bwc\b/i],
  ["builders risk", /\bbuilders?\s*risk\b/i],
  ["inland marine", /\binland marine\b/i],
  ["professional/E&O", /\be\s*&\s*o\b|\bprofessional\b/i],
  ["condo association", /\bcondo association\b/i],
];

const EXTRA_ALIASES = [
  ["frontline commercial", "Frontline Commercial"],
  ["selective flood", "Selective (NFIP)"],
  ["selective nfip", "Selective (NFIP)"],
  ["selective", "Selective (NFIP)"],
  ["orion 180", "Orion180"],
  ["orion180", "Orion180"],
  ["sage sure", "SageSure"],
  ["sagesure", "SageSure"],
  ["stand insurance", "Stand"],
  ["typtap", "TypTap"],
  ["typ tap", "TypTap"],
];

export function parseFacts(text, carriers = []) {
  const raw = String(text || "");
  const q = raw.toLowerCase();
  const input = {
    line: null,
    county: null,
    triCounty: false,
    coverageA: null,
    roofAge: null,
    roofType: null,
    roofTypeKnown: false,
    waterHeaterAge: null,
    priorInsurance: null,
    wiring: null,
    occupancy: null,
    yearBuilt: null,
    claims: null,
    hazards: [],
    panel: null,
    plumbing: null,
    pool: null,
    trampoline: null,
    dog: null,
    coastFeet: null,
    construction: null,
    roofProduct: null,
  };
  const asked = {};

  for (const [line, re] of LINE_PATTERNS) {
    if (re.test(raw)) {
      input.line = line;
      asked.line = true;
      break;
    }
  }
  if (!input.line && /\b(house|home)\b/i.test(raw)) {
    input.line = "HO3";
    asked.line = true;
  }

  const countyHit = matchCounty(raw);
  if (countyHit) {
    input.county = countyHit;
    asked.county = true;
  }
  if (/tri[-\s]?county/i.test(raw)) {
    input.triCounty = true;
    asked.county = true;
  }

  const cov = matchMoney(raw);
  if (cov != null && /coverage\s*a|cov\.?\s*a|house coverage|dwelling/i.test(raw)) {
    input.coverageA = cov;
    asked.coverageA = true;
  }

  const roof = matchRoof(raw);
  if (roof) {
    input.roofAge = roof.age;
    asked.roof = true;
    if (roof.type) {
      input.roofType = roof.type;
      input.roofTypeKnown = true;
      asked.roofType = true;
    } else {
      input.roofType = "unknown";
      input.roofTypeKnown = false;
      asked.roofType = true;
    }
  }

  const wh = raw.match(/(\d{1,2})\s*(?:year|yr)s?\s*old\s*water\s*heater/i)
    || raw.match(/water\s*heater(?:\s+\w+){0,5}?\s*(\d{1,2})\s*(?:year|yr)/i);
  if (wh) {
    input.waterHeaterAge = Number(wh[1]);
    asked.waterHeater = true;
  }

  if (/no prior (coverage|insurance)|without prior|no prior coverage|gap in coverage|prior coverage none/i.test(raw)) {
    input.priorInsurance = "none";
    asked.prior = true;
  } else if (/has prior (coverage|insurance)|with prior insurance/i.test(raw)) {
    input.priorInsurance = "yes";
    asked.prior = true;
  }

  if (/single[\s-]?strand/i.test(raw) && /alum/i.test(raw)) {
    input.wiring = "single_strand_aluminum";
    asked.wiring = true;
  } else if (/multi[\s-]?strand/i.test(raw) && /alum/i.test(raw)) {
    input.wiring = "multi_strand_aluminum";
    asked.wiring = true;
  } else if (/knob\s*(?:and|&)\s*tube/i.test(raw)) {
    input.wiring = "knob_and_tube";
    asked.wiring = true;
  } else if (/aluminum wiring|alum(?:inum)? wiring/i.test(raw)) {
    input.wiring = "aluminum";
    asked.wiring = true;
  }

  if (/\bvacant\b/i.test(raw)) {
    input.occupancy = "vacant";
    asked.occupancy = true;
  } else if (/tenant|renter lives|tenant-occupied|tenant occupied/i.test(raw)) {
    input.occupancy = "tenant";
    asked.occupancy = true;
  } else if (/owner[-\s]?occupied|owner lives/i.test(raw)) {
    input.occupancy = "owner";
    asked.occupancy = true;
  } else if (/\bseasonal\b|\bsecondary home\b/i.test(raw)) {
    input.occupancy = "seasonal";
    asked.occupancy = true;
  }

  if (/\btesla\b|\btelsa\b|\bsolar roofs?\b|\bsolar shingles?\b|\bsolar tiles?\b/i.test(raw)) {
    input.roofProduct = "solar";
    asked.roofProduct = true;
  }

  if (/diving board/i.test(raw)) input.hazards.push("diving_board");
  if (/trampoline/i.test(raw)) input.hazards.push("trampoline");
  if (/\bpool\b/i.test(raw)) input.hazards.push("pool");
  if (input.hazards.length) asked.hazards = true;

  if (/federal pacific|\bfpe\b/i.test(raw)) {
    input.panel = "federal_pacific";
    asked.panel = true;
  } else if (/zinsco|stab-?lok|stablok/i.test(raw)) {
    input.panel = "zinsco";
    asked.panel = true;
  } else if (/\bfuses?\b/i.test(raw)) {
    input.panel = "fuses";
    asked.panel = true;
  }
  if (/polybutylene|poly[\s-]?but|quest\s*pipes?|\bpb\b(?:\s*pipes?|\s*piping)?|poly\s*pipes?|poly\s*piping|\bpoly\b/i.test(raw)) {
    input.plumbing = "polybutylene";
    asked.plumbing = true;
  } else if (/cast[\s-]?iron/i.test(raw)) {
    input.plumbing = "cast_iron";
    asked.plumbing = true;
  } else if (/galvanized/i.test(raw)) {
    input.plumbing = "galvanized";
    asked.plumbing = true;
  }

  const built = raw.match(/\bbuilt in\s*(19\d{2}|20\d{2})\b/i);
  if (built) {
    input.yearBuilt = Number(built[1]);
    asked.yearBuilt = true;
  }

  if (!input.line && (asked.roof || asked.waterHeater || asked.plumbing || asked.panel)) {
    input.line = "HO3";
    asked.line = true;
  }

  const carrierName = matchCarrier(raw, carriers);
  const factKeys = Object.keys(asked).filter((k) => k !== "line" && k !== "county");
  let intent = "none";
  if (/min(?:imum)?/i.test(raw) && /coverage\s*a|cov\.?\s*a|house coverage/i.test(raw)) intent = "min_cov";
  else if (carrierName && input.line && /\b(write|writes|take|takes|accept|can|does|do)\b/i.test(raw) && factKeys.length === 0) {
    intent = "appetite";
  } else if (/\bwho\b/i.test(raw) || factKeys.length > 0 || input.occupancy) intent = "who";

  return { raw, input, asked, intent, carrierName, factKeys };
}

export function mergeForm(parsed, sp) {
  const input = { ...parsed.input, hazards: [...(parsed.input.hazards || [])] };
  const asked = { ...parsed.asked };
  const get = (k) => {
    const v = sp?.[k];
    if (Array.isArray(v)) return String(v[0] ?? "").trim();
    return v == null ? "" : String(v).trim();
  };
  if (get("line")) {
    input.line = get("line");
    asked.line = true;
  }
  if (get("county")) {
    input.county = get("county");
    asked.county = true;
  }
  const num = (k) => {
    const v = get(k).replace(/[$,]/g, "");
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const cov = num("coverageA");
  if (cov != null) {
    input.coverageA = cov;
    asked.coverageA = true;
  }
  const roofAge = num("roofAge");
  if (roofAge != null) {
    input.roofAge = roofAge;
    asked.roof = true;
  }
  if (get("roofType")) {
    input.roofType = get("roofType");
    input.roofTypeKnown = true;
    asked.roofType = true;
  }
  if (get("occupancy")) {
    input.occupancy = get("occupancy");
    asked.occupancy = true;
  }
  if (get("construction")) {
    input.construction = get("construction");
    asked.construction = true;
  }
  const year = num("yearBuilt");
  if (year != null) {
    input.yearBuilt = year;
    asked.yearBuilt = true;
  }
  const claims = num("claims");
  if (claims != null) {
    input.claims = claims;
    asked.claims = true;
  }
  const coast = num("coastFeet");
  if (coast != null) {
    input.coastFeet = coast;
    asked.coast = true;
  }
  for (const key of ["pool", "trampoline", "dog"]) {
    const v = get(key);
    if (v === "yes" || v === "no") {
      input[key] = v;
      asked[key] = true;
    }
  }
  const text = get("facts");
  const scope = text ? "stated" : "full";
  const factKeys = Object.keys(asked).filter((k) => !["line", "county"].includes(k));
  let intent = parsed.intent;
  if (scope === "full") intent = "form";
  else if (intent === "none" && (factKeys.length || input.line)) intent = "who";
  return { ...parsed, input, asked, factKeys, scope, intent, carrierName: parsed.carrierName };
}

function matchCounty(raw) {
  const q = raw.toLowerCase();
  const sorted = [...COUNTIES].sort((a, b) => b.length - a.length);
  for (const c of sorted) {
    const name = c.toLowerCase().replace(/\./g, "");
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[-.\\s]+")}\\b`, "i");
    if (re.test(q.replace(/\./g, ""))) return c;
  }
  if (/\bmiami\b/i.test(raw) && !/miami beach/i.test(raw)) return "Miami-Dade";
  return null;
}

function matchMoney(raw) {
  const m = raw.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(k|m)?/i);
  if (!m) return null;
  let n = Number(m[1].replace(/,/g, ""));
  if (/k/i.test(m[2] || "")) n *= 1000;
  if (/m/i.test(m[2] || "")) n *= 1000000;
  return n;
}

const ROOF_WORD = "architectural|3[\\s-]?tab|shingles?|tiles?|metal|standing seam|flat|wood shake";

function matchRoof(raw) {
  const typeRe = new RegExp(ROOF_WORD, "i");
  let m = raw.match(new RegExp(`(\\d{1,2})[-\\s]*(?:year|yr)s?[-\\s]*old\\s*(${ROOF_WORD})?\\s*roof`, "i"));
  if (m) return { age: Number(m[1]), type: roofType(m[2]) };
  m = raw.match(new RegExp(`(${ROOF_WORD})\\s+roof[^.]{0,40}?(\\d{1,2})\\s*(?:year|yr)`, "i"));
  if (m) return { age: Number(m[2]), type: roofType(m[1]) };
  m = raw.match(/(?:over|older than|more than)\s*(\d{1,2})\s*(?:year|yr)s?(?:\s*old)?(?:\s+(architectural|3[\s-]?tab|shingles?|tiles?|metal|standing seam|flat|wood shake))?(?:\s*roof)?/i);
  if (m) return { age: Number(m[1]) + 1, type: roofType(m[2]) || roofType(typeRe.exec(raw)?.[0]) };
  m = raw.match(new RegExp(`(\\d{1,2})\\s*\\+\\s*(?:year|yr)s?(?:\\s*old)?\\s*(${ROOF_WORD})?(?:\\s*roof)?`, "i"));
  if (m) return { age: Number(m[1]) + 1, type: roofType(m[2]) || roofType(typeRe.exec(raw)?.[0]) };
  m = raw.match(new RegExp(`(\\d{1,2})\\s*(?:year|yr)s?(?:\\s*old)?\\s*(${ROOF_WORD})(?:\\s*roof)?`, "i"));
  if (m) return { age: Number(m[1]), type: roofType(m[2]) };
  m = raw.match(/(\d{1,2})[-\s]*(?:year|yr)s?[-\s]*old\s*roof/i);
  if (m) return { age: Number(m[1]), type: null };
  m = raw.match(/roof(?:\s+\w+){0,4}?\s*(?:is|of|age)?\s*(\d{1,2})\s*(?:year|yr)/i);
  if (m) {
    const type = typeRe.exec(raw);
    return { age: Number(m[1]), type: type ? roofType(type[1]) : null };
  }
  m = raw.match(/(?:over|older than|more than)\s*(\d{1,2})\b/i);
  if (m && typeRe.test(raw)) return { age: Number(m[1]) + 1, type: roofType(typeRe.exec(raw)[0]) };
  return null;
}

function roofType(word) {
  if (!word) return null;
  const w = word.toLowerCase();
  if (w.startsWith("arch")) return "architectural";
  if (w.includes("3")) return "3tab";
  if (w.includes("wood")) return "wood";
  if (w.includes("shingle")) return "shingle";
  if (w.includes("tile")) return "tile";
  if (w.includes("metal") || w.includes("standing")) return "metal";
  if (w.includes("flat")) return "flat";
  return null;
}

export function matchCarrier(raw, carriers) {
  const names = [];
  for (const [alias, canon] of EXTRA_ALIASES) names.push([alias, canon]);
  for (const c of carriers) {
    names.push([c.name, c.name]);
    const aliases = Array.isArray(c.aliases) ? c.aliases : [];
    for (const a of aliases) names.push([a, c.name]);
  }
  names.sort((a, b) => b[0].length - a[0].length);
  const hay = raw.toLowerCase();
  for (const [alias, canon] of names) {
    if (alias.length < 3) continue;
    const re = new RegExp(`\\b${alias.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (re.test(hay)) return canon;
  }
  return null;
}

const SOLAR_LINE = /\b(tesla|telsa)\b|solar roofs?|solar shingles?|solar tiles?/i;

export function solarRoofHits(text) {
  const lines = String(text || "")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1] || "";
    const prev = lines[i - 1] || "";
    let blob = line;
    if (!/[.!?]$/.test(line) && next && next.length < 220 && !/^[@•*-]/.test(next)) blob = `${line} ${next}`;
    if (/ineligible roof|eligible roof/i.test(prev)) blob = `${prev} ${blob}`;
    if (/\b(tesla|telsa)\b/i.test(blob) && !/roof|shingle|tile/i.test(blob)) continue;
    if (/solar panels?/i.test(blob) && !/solar roofs?|solar shingles?|solar tiles?|roof tiles?|roofing systems?/i.test(blob)) continue;
    if (!SOLAR_LINE.test(blob) && !/photo-?voltaic cells/i.test(blob)) continue;
    if (/liability limitation|this limitation can be removed|property coverage/i.test(blob) && !/not eligible|ineligible|unacceptable/i.test(blob)) {
      continue;
    }
    const verdict = solarRoofVerdict(blob);
    if (!verdict) continue;
    hits.push({ verdict, blob: blob.slice(0, 500) });
  }
  return hits;
}

export function solarRoofVerdict(blob) {
  const no = /\b(ineligible|not eligible|unacceptable|not acceptable)\b|\bno tesla\b/i.test(blob);
  const refer = /approval|refer to/i.test(blob);
  const yes = /\b(are eligible|is eligible|acceptable)\b/i.test(blob);
  if (no && refer) return "maybe";
  if (no) return "no";
  if (refer) return "maybe";
  if (yes && !no) {
    if (/solar panels?/i.test(blob) && !/\b(tesla|telsa)\b/i.test(blob)) return null;
    return "yes";
  }
  if (/\b(tesla|telsa)\b/i.test(blob) && /roof|shingle|tile/i.test(blob)) return "mention";
  return null;
}

export function significantTerms(text) {
  const stop = new Set(`a an the of to for in on and or who what when will can does do is are was be this that with from take takes write writes about old year years how who will it they them`.split(/\s+/));
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !stop.has(w));
}
