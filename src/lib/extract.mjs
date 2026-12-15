/** Turn a guide page into structured rules. Live only when the line is clear. */

const HOME = new Set(["HO3", "HO5", "HO6", "HO4", "DP1", "DP3", "wind-only"]);
const ROOF_LINES = new Set(["HO3", "HO5", "HO6", "HO4", "DP1", "DP3", "wind-only"]);

export function extractPageRules(ctx) {
  const lines = String(ctx.text || "")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let section = "unknown";
  const found = [];
  lines.forEach((line, index) => {
    const bare = line.replace(/^[^A-Za-z0-9]+/, "").trim();
    if (bare.length < 80 && /^(ineligible|unacceptable|not acceptable|do not submit|risks we do not)/i.test(bare)) {
      section = "ineligible";
      return;
    }
    if (bare.length < 90 && /^(referred|refer to underwriting|submit to uw)/i.test(bare)) {
      section = "refer";
      return;
    }
    if (bare.length < 80 && /^(eligible|acceptable risks)/i.test(bare)) {
      section = "eligible";
      return;
    }
    const prev = lines.slice(Math.max(0, index - 6), index).join(" ");
    const bits = readLine(line, section, prev);
    for (const bit of bits) found.push(bit);
  });
  return found.flatMap((bit, i) => materialize(bit, ctx, i));
}

function readLine(line, section, prev) {
  const out = [];
  const roof = readRoof(line);
  if (roof) out.push(roof);
  const wiring = readWiring(line, section);
  if (wiring) out.push(wiring);
  const occ = readOccupancy(line, section);
  if (occ) out.push(occ);
  const wh = readWaterHeater(line, section);
  if (wh) out.push(wh);
  const prior = readPrior(line, section);
  if (prior) out.push(prior);
  const cov = readCoverage(line, prev);
  if (cov) out.push(cov);
  const panel = readPanel(line, section);
  if (panel) out.push(panel);
  const plumb = readPlumbing(line, section);
  if (plumb) out.push(plumb);
  return out;
}

function readRoof(line) {
  if (!/roof|shingle|tile|metal|architectural/i.test(line)) return null;
  if (/roof deck|roof credit|roof type original|loss settlement/i.test(line)) return null;
  if (/remaining life|useful life|life expectancy/i.test(line)) return null;
  const map = {};
  let any = null;
  const clauses = line.split(/,| and /i);
  for (const clause of clauses) {
    const ages = agesIn(clause);
    if (!ages.length) continue;
    const materials = materialsIn(clause);
    if (!materials.length) {
      if (ages.length === 1 && /roof/i.test(clause) && !/shingle|tile|metal|flat|wood|slate/i.test(line)) {
        any = ages[0].max;
      }
      continue;
    }
    for (const mat of materials) map[mat] = ages[0].max;
  }
  if (!Object.keys(map).length && any == null) {
    const ages = agesIn(line);
    const materials = materialsIn(line);
    if (ages.length === 1 && materials.length) {
      for (const mat of materials) map[mat] = ages[0].max;
    } else if (ages.length === 1 && /all roofs|any roof|roofs? (?:over|older)/i.test(line)) {
      any = ages[0].max;
    }
  }
  if (!Object.keys(map).length && any == null) return null;
  const conditional = /\bunless\b|\bif\b/i.test(line);
  return {
    kind: "roof",
    conditions: {
      ...(Object.keys(map).length ? { max_roof_age: map } : {}),
      ...(any != null ? { max_roof_age_any: any } : {}),
    },
    hard: true,
    clean: !conditional && line.length < 320,
    quote: line.slice(0, 500),
    lines: "roof",
  };
}

function agesIn(clause) {
  const out = [];
  const patterns = [
    [/(\d{1,2})\s*(?:years|yrs)\s*(?:or less|or newer|old or newer|and newer)/i, (n) => n],
    [/up to\s*(\d{1,2})/i, (n) => n],
    [/within\s*(\d{1,2})\s*(?:years|yrs)/i, (n) => n],
    [/less than\s*(\d{1,2})/i, (n) => n - 1],
    [/<\s*(\d{1,2})/i, (n) => n - 1],
    [/(\d{1,2})\s*(?:years|yrs)\s*(?:and older|or older)[^.]{0,30}(?:not eligible|ineligible|unacceptable)/i, (n) => n - 1],
    [/older than\s*(\d{1,2})/i, (n) => n],
    [/over\s*(\d{1,2})\s*(?:years|yrs)/i, (n) => n],
  ];
  for (const [re, fn] of patterns) {
    const m = clause.match(re);
    if (!m) continue;
    const n = Number(m[1]);
    if (n < 1 || n > 60) continue;
    const max = fn(n);
    if (max >= 1 && max <= 60) out.push({ max });
  }
  return out;
}

function materialsIn(text) {
  const t = text.toLowerCase();
  const out = [];
  if (/architectural|arch(?:itecture)?\s*shingle/.test(t)) out.push("architectural");
  if (/3[\s-]?tab/.test(t)) out.push("3tab");
  if (/composite|composition|\bcomp\b|shingle/.test(t) && !out.includes("architectural") && !out.includes("3tab")) {
    out.push("shingle");
  } else if (/shingle/.test(t) && !out.includes("shingle")) {
    if (!/architectural|3[\s-]?tab/.test(t)) out.push("shingle");
  }
  if (/tile/.test(t)) out.push("tile");
  if (/\bmetal\b/.test(t)) out.push("metal");
  if (/\bflat\b/.test(t)) out.push("flat");
  if (/wood shake|wood shingle/.test(t)) out.push("wood");
  if (/slate/.test(t)) out.push("slate");
  return [...new Set(out)];
}

function readWiring(line, section) {
  const l = line.toLowerCase();
  if (/siding|screen|enclosure|framing|gutter/.test(l) && !/wiring|branch|circuit|knob/.test(l)) return null;
  const types = [];
  if (/single[\s-]?strand/.test(l) && /alum/.test(l)) types.push("single_strand_aluminum");
  else if (/multi[\s-]?strand/.test(l) && /alum/.test(l)) types.push("multi_strand_aluminum");
  else if (/alum/.test(l) && /wir/.test(l)) types.push("aluminum");
  if (/knob/.test(l) && /tube/.test(l)) types.push("knob_and_tube");
  if (/cloth wir|fabric insulated wiring/.test(l)) types.push("cloth");
  if (!types.length) return null;
  const decision = decide(line, section);
  if (decision === "unclear") return { kind: "wiring", conditions: { wiring_note: types }, hard: false, clean: false, quote: line.slice(0, 500), lines: "home" };
  if (decision === "no") {
    return { kind: "wiring", conditions: { wiring_excluded: types }, hard: true, clean: line.length < 280, quote: line.slice(0, 500), lines: "home" };
  }
  if (decision === "yes") {
    return { kind: "wiring", conditions: { wiring_ok: types }, hard: false, clean: line.length < 280, quote: line.slice(0, 500), lines: "home" };
  }
  return { kind: "wiring", conditions: { wiring_refer: types }, hard: false, clean: line.length < 280, quote: line.slice(0, 500), lines: "home" };
}

function readOccupancy(line, section) {
  const l = line.toLowerCase();
  if (!/\bvacant\b|owner[-\s]?occupied|tenant[-\s]?occupied/.test(l)) return null;
  const decision = decide(line, section);
  const short = line.length < 90;
  if (/\bvacant\b/.test(l) && (decision === "no" || (section === "ineligible" && short))) {
    return { kind: "occupancy", conditions: { occupancy_excluded: ["vacant"] }, hard: true, clean: short || decision === "no", quote: line.slice(0, 400), lines: "home" };
  }
  if (/owner[-\s]?occupied only/.test(l)) {
    return { kind: "occupancy", conditions: { occupancy_allowed: ["owner"] }, hard: true, clean: true, quote: line.slice(0, 400), lines: "home" };
  }
  return null;
}

function readWaterHeater(line, section) {
  if (!/water heater/i.test(line)) return null;
  const over = line.match(/(?:over|older than|more than)\s*(\d{1,2})\s*(?:years|yrs)/i);
  const less = line.match(/less than\s*(\d{1,2})\s*(?:years|yrs)/i);
  if (!over && !less) return null;
  const conditional = /\bunless\b/i.test(line);
  if (less) {
    const max = Number(less[1]) - 1;
    return {
      kind: "water",
      conditions: { max_water_heater_age: max },
      hard: true,
      clean: !conditional && line.length < 240,
      quote: line.slice(0, 400),
      lines: "home",
    };
  }
  const n = Number(over[1]);
  const decision = decide(line, section);
  if (decision === "refer" || /submit|unbound|refer/i.test(line)) {
    return { kind: "water", conditions: { water_heater_refer_over: n }, hard: false, clean: !conditional, quote: line.slice(0, 400), lines: "home" };
  }
  if (decision === "no" || section === "ineligible") {
    return { kind: "water", conditions: { max_water_heater_age: n }, hard: true, clean: !conditional && line.length < 220, quote: line.slice(0, 400), lines: "home" };
  }
  return { kind: "water", conditions: { water_heater_refer_over: n }, hard: false, clean: false, quote: line.slice(0, 400), lines: "home" };
}

function readPrior(line, section) {
  const l = line.toLowerCase();
  if (!/prior insurance|prior coverage|no prior/.test(l)) return null;
  if (/prior to|prior claims|prior lapse for late|not required/.test(l) && /not required/.test(l)) {
    return { kind: "prior", conditions: { prior_insurance: "not_required" }, hard: false, clean: true, quote: line.slice(0, 400), lines: "home" };
  }
  if (/not required/.test(l)) return null;
  if (/must have prior|prior is required|prior insurance in the past|no prior insurance must|no prior insurance need/i.test(line)) {
    const refer = /approval|underwriting|refer|submit/i.test(line) || section === "refer";
    return {
      kind: "prior",
      conditions: { prior_insurance: refer ? "refer" : "required" },
      hard: !refer,
      clean: line.length < 260,
      quote: line.slice(0, 400),
      lines: "home",
    };
  }
  return null;
}

function readCoverage(line, prev) {
  if (!/coverage\s*a\b|cov\.?\s*a\b/i.test(line)) return null;
  if (/deductible|maximum|greater than|or less|may not exceed|per \$|loss assessment|scheduled|factor|hurricane/i.test(line)) return null;
  const monies = [...line.matchAll(/\$\s*([\d,]{4,})/g)].map((m) => Number(m[1].replace(/,/g, "")));
  if (!monies.length || monies[0] < 50000) return null;
  const tri = /tri[-\s]?county|miami-dade|broward|palm beach/i.test(line);
  const non = /non[-\s]?tri|rest of state/i.test(line);
  const last = String(prev || "").slice(-90);
  const saysMin = /\bmin(?:imum)?\b|\bat least\b|\bno less than\b/i.test(line) || (/\bminimum\b/i.test(last) && last.length < 90);
  const under = /less than\s*\$/i.test(line) && /ineligible|not eligible|unacceptable/i.test(line);
  if (!saysMin && !under) return null;
  const cond = {};
  if (tri && non) return null;
  if (tri) cond.min_coverage_a = { tri: monies[0], counties: { "Miami-Dade": monies[0], Broward: monies[0], "Palm Beach": monies[0] } };
  else cond.min_coverage_a = { default: monies[0] };
  return { kind: "cov", conditions: cond, hard: true, clean: line.length < 220 && monies.length === 1, quote: line.slice(0, 400), lines: "home" };
}

function readPanel(line, section) {
  if (!/federal pacific|zinsco|stab-?lok/i.test(line)) return null;
  const decision = decide(line, section);
  if (decision !== "no" && section !== "ineligible") return null;
  const panels = [];
  if (/federal pacific/i.test(line)) panels.push("federal_pacific");
  if (/zinsco|stab-?lok/i.test(line)) panels.push("zinsco");
  return { kind: "panel", conditions: { panel_excluded: panels }, hard: true, clean: line.length < 240, quote: line.slice(0, 400), lines: "home" };
}

function readPlumbing(line, section) {
  if (!/polybutylene|galvanized/i.test(line)) return null;
  const decision = decide(line, section);
  if (decision !== "no" && section !== "ineligible" && !/not eligible|ineligible|unacceptable|not acceptable/i.test(line)) return null;
  const types = [];
  if (/polybutylene/i.test(line)) types.push("polybutylene");
  if (/galvanized/i.test(line)) types.push("galvanized");
  return { kind: "plumb", conditions: { plumbing_excluded: types }, hard: true, clean: line.length < 240, quote: line.slice(0, 400), lines: "home" };
}

function decide(line, section) {
  const l = line.toLowerCase();
  const refer = /\brefer|submit to|underwriter|unbound|we will review/.test(l) || section === "refer";
  const no = /\b(not eligible|ineligible|unacceptable|not acceptable|do not (accept|write|insure|submit)|does not (accept|write)|will not write|prohibited)\b/.test(l)
    || /^no\b/.test(l.trim())
    || /\bno\b[.!]?\s*$/.test(l)
    || /\?\s*no\b/.test(l);
  const yes = /\b(acceptable|is eligible|are eligible|we accept|will accept|permitted)\b/.test(l);
  if (refer && !no) return "refer";
  if (no && !yes) return "no";
  if (yes && !no) return "yes";
  if (section === "ineligible" && !yes) return "no";
  return "unclear";
}

function materialize(bit, ctx, index) {
  const targets = targetLines(ctx, bit.lines);
  if (!targets.length) return [];
  const forceDraft = ctx.needsCheck || ctx.isLatest === false || ctx.sourceKind === "carrier_email" || !bit.clean;
  const text = sentenceFor(bit);
  return targets.map((line) => ({
    line,
    ruleType: bit.hard ? "eligibility_requirement" : "underwriting_note",
    text,
    conditions: bit.conditions,
    hard: bit.hard && !forceDraft ? true : bit.hard,
    quote: bit.quote,
    confidence: ctx.confidence || "MEDIUM",
    status: forceDraft ? "draft" : "live",
    sourceKind: ctx.sourceKind || "guide",
    sourceLabel: ctx.sourceLabel,
    guideId: ctx.guideId,
    page: ctx.page,
    sourceUrl: ctx.sourceUrl || "",
    sourceDate: ctx.sourceDate || "",
    sourceSender: ctx.sender || "",
    sourceSubject: ctx.subject || "",
    verifyFlag: false,
    lastVerified: ctx.sourceDate || null,
    verifiedBy: forceDraft ? "" : "guide extract",
    localKey: `${ctx.guideId}:${ctx.page}:${index}:${line}`,
  }));
}

function targetLines(ctx, kind) {
  const lines = ctx.lines || [];
  if (kind === "roof") return lines.filter((l) => ROOF_LINES.has(l));
  if (kind === "home") {
    const home = lines.filter((l) => HOME.has(l));
    if (home.length) return home;
    if (!lines.length) return ["HO3"];
    return [];
  }
  return lines.length ? lines : ["HO3"];
}

function sentenceFor(bit) {
  const c = bit.conditions || {};
  if (c.max_roof_age) {
    const bits = Object.entries(c.max_roof_age).map(([k, n]) => `${label(k)} roofs can be up to ${n} years old`);
    return cap(bits.join(". ") + ".");
  }
  if (c.max_roof_age_any != null) return `Any roof can be up to ${c.max_roof_age_any} years old.`;
  if (c.wiring_excluded) return `They will not take ${c.wiring_excluded.map(wireWord).join(" or ")}.`;
  if (c.wiring_ok) return `They will take ${c.wiring_ok.map(wireWord).join(" or ")}.`;
  if (c.wiring_refer) return `Ask them first about ${c.wiring_refer.map(wireWord).join(" or ")}.`;
  if (c.occupancy_excluded?.includes("vacant")) return "They will not take a vacant home.";
  if (c.occupancy_allowed?.includes("owner")) return "The owner must live in the home.";
  if (c.max_water_heater_age != null) return `The water heater must be ${c.max_water_heater_age} years old or less.`;
  if (c.water_heater_refer_over != null) return `Ask them first if the water heater is over ${c.water_heater_refer_over} years old.`;
  if (c.prior_insurance === "required") return "They will not take a home with no prior coverage.";
  if (c.prior_insurance === "refer") return "Ask them first if there is no prior coverage.";
  if (c.prior_insurance === "not_required") return "They do not require prior coverage.";
  if (c.min_coverage_a?.tri) return `They need Coverage A of at least $${Number(c.min_coverage_a.tri).toLocaleString("en-US")} in Miami-Dade, Broward, and Palm Beach.`;
  if (c.min_coverage_a?.default) return `They need Coverage A of at least $${Number(c.min_coverage_a.default).toLocaleString("en-US")}.`;
  if (c.panel_excluded) return "They will not take this electrical panel.";
  if (c.plumbing_excluded) return `They will not take ${c.plumbing_excluded.join(" or ")} pipes.`;
  return "See the guide.";
}

function label(k) {
  return { shingle: "Shingle", architectural: "Architectural shingle", "3tab": "3-tab shingle", tile: "Tile", metal: "Metal", flat: "Flat", wood: "Wood", slate: "Slate" }[k] || k;
}

function wireWord(k) {
  return {
    single_strand_aluminum: "single strand aluminum wiring",
    multi_strand_aluminum: "multi strand aluminum wiring",
    aluminum: "aluminum wiring",
    knob_and_tube: "knob and tube wiring",
    cloth: "cloth wiring",
  }[k] || k;
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function linesFromRaw(raw) {
  const s = String(raw || "").toLowerCase();
  const out = new Set();
  if (/ho-?3|homeowners/.test(s)) out.add("HO3");
  if (/ho-?5/.test(s)) out.add("HO5");
  if (/ho-?6|condo/.test(s) && !/association/.test(s)) out.add("HO6");
  if (/ho-?4|renters/.test(s)) out.add("HO4");
  if (/dp-?1/.test(s)) out.add("DP1");
  if (/dp-?3|dwelling/.test(s)) out.add("DP3");
  if (/flood/.test(s)) out.add("flood");
  if (/wind/.test(s)) out.add("wind-only");
  if (/umbrella/.test(s)) out.add("umbrella (personal/commercial)");
  if (/commercial auto/.test(s)) out.add("commercial auto");
  if (/\bauto\b/.test(s) && !/commercial/.test(s)) out.add("personal auto");
  if (/bop/.test(s)) out.add("BOP");
  if (/\bgl\b|general liability/.test(s)) out.add("GL");
  if (/workers|wc\b/.test(s)) out.add("WC");
  if (/liquor/.test(s)) out.add("liquor");
  if (/home \(ho\)|multi\/ho/.test(s) && out.size === 0) out.add("HO3");
  return [...out];
}
