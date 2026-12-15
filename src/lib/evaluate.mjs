import { STRINGS } from "./copy.mjs";
import {
  asObj,
  citationLine,
  confidenceWords,
  minCoverage,
  money,
  ROOF_WORD,
  roofLimit,
  TRI,
} from "./format.mjs";

const RANK = { HIGH: 3, MEDIUM: 2, LOW: 1 };

export function judgeAll(carriers, input, scope) {
  const cards = [];
  for (const carrier of carriers) {
    if (input.carrierName && !sameName(carrier.name, input.carrierName)) continue;
    const card = judgeCarrier(carrier, input, scope);
    if (card) cards.push(card);
  }
  const yes = cards.filter((c) => c.bucket === "yes").sort(sortYes);
  const maybe = cards.filter((c) => c.bucket === "maybe").sort((a, b) => a.name.localeCompare(b.name));
  const no = cards.filter((c) => c.bucket === "no").sort((a, b) => a.name.localeCompare(b.name));
  return { yes, maybe, no };
}

function sortYes(a, b) {
  const rank = (c) => RANK[c.confidence] || 0;
  if (rank(b) !== rank(a)) return rank(b) - rank(a);
  if (b.passCount !== a.passCount) return b.passCount - a.passCount;
  return a.name.localeCompare(b.name);
}

export function judgeCarrier(carrier, input, scope) {
  const rules = preferNewer(
    (carrier.rules || [])
      .map((r) => ({ ...normalizeRule(r), carrier: carrier.name }))
      .filter((r) => lineOk(r, input.line)),
  );
  const live = rules.filter((r) => r.status === "live");
  const drafts = rules.filter((r) => r.status === "draft" && r.sourceKind !== "logins_sheet");
  const sheets = rules.filter((r) => r.sourceKind === "logins_sheet");
  const hasGuide = (carrier.guides || []).some((g) => !input.line || (g.lines || []).includes(input.line) || g.lines?.length === 0);

  if (scope === "stated") return judgeStated(carrier, input, live, drafts, sheets, hasGuide);
  return judgeFull(carrier, input, live, drafts, sheets, hasGuide);
}

function judgeStated(carrier, input, live, drafts, sheets, hasGuide) {
  const reasons = [];
  const knock = live.find((r) => r.ruleType === "appetite_no" && appetiteHits(r, input));
  if (knock) {
    reasons.push(reason("fail", "line", appetiteSentence(carrier.name, knock, false), knock));
  }
  const seen = new Set();
  for (const key of input.factKeys || []) {
    if (key === "roofType") continue;
    const row = judgeFact(key, input, live, drafts);
    if (!row || seen.has(row.field + row.sentence)) continue;
    seen.add(row.field + row.sentence);
    reasons.push(row);
  }
  if (!reasons.length && !live.length && !drafts.length && sheets.length) {
    return card(carrier, "maybe", [reason("soft", "sheet", STRINGS.sheetOnly, sheets[0])], { sheetOnly: true });
  }
  if (!reasons.length) {
    if (!hasGuide && !live.length) return null;
    return card(carrier, "maybe", [reason("silent", "guide", STRINGS.guideSilent, null)], { silent: true });
  }
  const bucket = reasons.some((r) => r.effect === "fail")
    ? "no"
    : reasons.every((r) => r.effect === "pass")
      ? "yes"
      : "maybe";
  return card(carrier, bucket, reasons, {
    silent: reasons.every((r) => r.effect === "silent"),
    passCount: reasons.filter((r) => r.effect === "pass").length,
  });
}

function judgeFull(carrier, input, live, drafts, sheets, hasGuide) {
  const reasons = [];
  let fail = false;
  let unknown = false;
  let pass = 0;
  let best = null;
  for (const rule of live) {
    const effect = evalRule(rule, input, "full");
    if (effect.effect === "na" || effect.effect === "info") continue;
    if (!best || (RANK[rule.confidence] || 0) > (RANK[best.confidence] || 0)) best = rule;
    if (effect.effect === "fail") {
      fail = true;
      addReason(reasons, "fail", effect.field, effect.sentence, rule);
    } else if (effect.effect === "unknown" || effect.effect === "soft") {
      unknown = true;
      addReason(reasons, effect.effect, effect.field, effect.sentence, rule);
    } else if (effect.effect === "pass") {
      pass += 1;
      addReason(reasons, "pass", effect.field, effect.sentence, rule);
    }
  }
  if (fail) {
    return card(carrier, "no", reasons.filter((r) => r.effect === "fail"), { passCount: pass, best });
  }
  if (!live.length && sheets.length) {
    return card(carrier, "maybe", [reason("soft", "sheet", STRINGS.sheetOnly, sheets[0])], { sheetOnly: true });
  }
  if (unknown) {
    const soft = reasons.filter((r) => r.effect !== "pass");
    soft.sort((a, b) => (a.field === "coverage" ? 0 : 1) - (b.field === "coverage" ? 0 : 1));
    return card(carrier, "maybe", soft.slice(0, 4), { passCount: pass, best });
  }
  if (pass > 0) return card(carrier, "yes", reasons.filter((r) => r.effect === "pass").slice(0, 4), { passCount: pass, best });
  if (hasGuide || drafts.length) {
    return card(carrier, "maybe", [reason("silent", "guide", STRINGS.guideSilent, drafts[0] || null)], { silent: true });
  }
  return null;
}

function judgeFact(key, input, live, drafts) {
  if (key === "roof" || key === "roofType") return judgeRoof(input, live, drafts);
  if (key === "waterHeater") return judgeWater(input, live, drafts);
  if (key === "prior") return judgePrior(input, live, drafts);
  if (key === "wiring") return judgeWiring(input, live, drafts);
  if (key === "occupancy") return judgeOccupancy(input, live, drafts);
  if (key === "coverageA") return judgeCov(input, live, drafts);
  if (key === "hazards" || key === "pool" || key === "trampoline" || key === "dog") return judgeHazards(input, live, drafts);
  if (key === "panel") return judgeList(input.panel, "panel_excluded", "They will not take this electrical panel.", "The guide does not say about this electrical panel.", live, drafts);
  if (key === "plumbing") return judgePlumbing(input, live, drafts);
  if (key === "yearBuilt") return judgeYear(input, live, drafts);
  if (key === "claims") return judgeClaims(input, live, drafts);
  return null;
}

function judgeRoof(input, live, drafts) {
  const age = input.roofAge;
  if (age == null) return null;
  if (!input.roofTypeKnown || input.roofType === "unknown") {
    return reason("unknown", "roof", `${STRINGS.roofTypePrompt} ${STRINGS.roofTypeMore}`, null);
  }
  const rule = pickRoof(live, input.roofType, age);
  const draft = pickRoof(drafts, input.roofType, age);
  const use = rule || draft;
  if (!use) return reason("silent", "roof", "The guide does not say how old a roof can be.", null);
  const word = ROOF_WORD[input.roofType] || "roof";
  const mixed = mixedShingle(use.conditions.max_roof_age, input.roofType, age);
  if (mixed) return reason(use.status === "live" ? "unknown" : "soft", "roof", mixed, use);
  const max = roofLimit(use.conditions.max_roof_age, input.roofType);
  if (max == null) return reason("silent", "roof", "The guide does not say about this roof type.", use);
  if (age > max) {
    const sentence = `A ${word} roof can be up to ${max} years old. This roof is ${age}. That is too old.`;
    return reason(use.status === "live" ? "fail" : "soft", "roof", sentence, use);
  }
  const sentence = `A ${word} roof can be up to ${max} years old. This roof is ${age}. That is ok.`;
  return reason(use.status === "live" ? "pass" : "soft", "roof", sentence, use);
}

function mixedShingle(map, type, age) {
  if (type !== "shingle" || !map) return null;
  const a = map["3tab"];
  const b = map.architectural;
  if (a == null || b == null || a === b) return null;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (age <= lo || age > hi) return null;
  return "Tell us if the shingle is 3-tab or architectural. The age limits are not the same.";
}

function pickRoof(rules, type, age) {
  const hits = rules.filter((r) => r.conditions.max_roof_age && roofLimit(r.conditions.max_roof_age, type) != null);
  if (!hits.length) return null;
  hits.sort((a, b) => (RANK[b.confidence] || 0) - (RANK[a.confidence] || 0));
  return hits[0];
}

function judgeWater(input, live, drafts) {
  const age = input.waterHeaterAge;
  const rules = [...live, ...drafts].filter((r) => r.conditions.max_water_heater_age != null || r.conditions.water_heater_refer_over != null);
  if (!rules.length) return reason("silent", "water", "The guide does not say about the water heater age.", null);
  const hard = rules
    .filter((r) => r.status === "live" && r.conditions.max_water_heater_age != null)
    .sort((a, b) => String(b.sourceDate || "").localeCompare(String(a.sourceDate || "")) || Number(a.conditions.max_water_heater_age) - Number(b.conditions.max_water_heater_age));
  if (hard.length) {
    const rule = hard[0];
    const max = Number(rule.conditions.max_water_heater_age);
    if (age > max) {
      return reason("fail", "water", `The water heater must be ${max} years old or less. This one is ${age}.`, rule);
    }
    return reason("pass", "water", `The water heater is ${age} years old. That fits this rule.`, rule);
  }
  const refer = rules
    .filter((r) => r.conditions.water_heater_refer_over != null || r.conditions.max_water_heater_age != null)
    .sort((a, b) => String(b.sourceDate || "").localeCompare(String(a.sourceDate || "")));
  const rule = refer[0];
  if (!rule) return reason("silent", "water", "The guide does not say about the water heater age.", null);
  const liveRule = rule.status === "live";
  const max = Number(rule.conditions.water_heater_refer_over);
  if (age > max) {
    return reason("soft", "water", `Ask them first. The water heater is ${age}. They want one ${max} years old or less.`, rule);
  }
  return reason(liveRule ? "pass" : "soft", "water", `The water heater is ${age} years old. That fits this rule.`, rule);
}

function judgePrior(input, live, drafts) {
  if (input.priorInsurance !== "none" && input.priorInsurance !== "yes") return null;
  const rule = [...live, ...drafts].find((r) => r.conditions.prior_insurance);
  if (!rule) return reason("silent", "prior", "The guide does not say about a gap in coverage.", null);
  const mode = rule.conditions.prior_insurance;
  if (input.priorInsurance === "yes" || mode === "not_required") {
    return reason(rule.status === "live" ? "pass" : "soft", "prior", "They do not block this for prior coverage.", rule);
  }
  if (mode === "required") {
    return reason(rule.status === "live" && rule.hard ? "fail" : "soft", "prior", "They will not take a home with no prior coverage.", rule);
  }
  return reason("soft", "prior", "Ask them first. There is no prior coverage.", rule);
}

function judgeWiring(input, live, drafts) {
  const want = input.wiring;
  const rules = [...live, ...drafts].filter((r) => r.conditions.wiring_excluded || r.conditions.wiring_ok || r.conditions.wiring_refer);
  const hit = rules.find((r) => wiringMatch(r, want));
  if (!hit) return reason("silent", "wiring", "The guide does not say about this wiring.", null);
  const word = wireWord(want);
  if ((hit.conditions.wiring_excluded || []).some((t) => wireCovers(t, want))) {
    return reason(hit.status === "live" && hit.hard ? "fail" : "soft", "wiring", `They will not take ${word}.`, hit);
  }
  if ((hit.conditions.wiring_refer || []).some((t) => wireCovers(t, want))) {
    return reason("soft", "wiring", `Ask them first about ${word}.`, hit);
  }
  return reason(hit.status === "live" ? "pass" : "soft", "wiring", `They will take ${word}.`, hit);
}

function wiringMatch(rule, want) {
  const all = [...(rule.conditions.wiring_excluded || []), ...(rule.conditions.wiring_ok || []), ...(rule.conditions.wiring_refer || [])];
  return all.some((t) => wireCovers(t, want));
}

function wireCovers(ruleType, want) {
  if (ruleType === want) return true;
  if (ruleType === "aluminum" && (want === "single_strand_aluminum" || want === "multi_strand_aluminum" || want === "aluminum")) return true;
  return false;
}

function wireWord(k) {
  return {
    single_strand_aluminum: "single strand aluminum wiring",
    multi_strand_aluminum: "multi strand aluminum wiring",
    aluminum: "aluminum wiring",
    knob_and_tube: "knob and tube wiring",
  }[k] || "this wiring";
}

function judgeOccupancy(input, live, drafts) {
  const occ = input.occupancy;
  if (occ === "seasonal" || occ === "secondary") {
    const waiver = [...live]
      .filter((rule) => rule.conditions.seasonal_primary_ok)
      .sort((a, b) => String(b.sourceDate || "").localeCompare(String(a.sourceDate || "")))[0];
    if (waiver) return reason("pass", "occupancy", waiver.text, waiver);
  }
  const rules = [...live, ...drafts].filter((r) => r.conditions.occupancy_excluded || r.conditions.occupancy_allowed || r.ruleType === "appetite_no" || r.ruleType === "appetite_yes");
  for (const rule of rules) {
    const bad = rule.conditions.occupancy_excluded || [];
    const ok = rule.conditions.occupancy_allowed || [];
    if (bad.includes(occ) || (rule.ruleType === "appetite_no" && bad.includes(occ))) {
      return reason(rule.status === "live" ? "fail" : "soft", "occupancy", occupancyNo(rule, occ), rule);
    }
    if (ok.length && !ok.includes(occ) && rule.hard) {
      return reason(rule.status === "live" ? "fail" : "soft", "occupancy", occupancyNo(rule, occ), rule);
    }
    if (ok.includes(occ)) {
      const who = rule.carrier || "They";
      const sentence = rule.line === "flood"
        ? `${who} will take this flood. ${STRINGS.nfipGloss}`
        : `${who} will take this when a ${occ === "tenant" ? "renter lives there" : occ === "vacant" ? "home is vacant" : "owner lives there"}.`;
      return reason(rule.status === "live" ? "pass" : "soft", "occupancy", sentence, rule);
    }
  }
  return reason("silent", "occupancy", "The guide does not say about who lives there.", null);
}

function occupancyNo(rule, occ) {
  if (occ === "tenant") return "They will not take it when a renter lives there.";
  if (occ === "vacant") return "They will not take a vacant home.";
  if (occ === "owner") return "They will not take it when the owner lives there.";
  return "They will not take this occupancy.";
}

function judgeCov(input, live, drafts) {
  const limitHit = judgeLimits(input, [...live, ...drafts]);
  const rules = [...live, ...drafts].filter((r) => r.conditions.min_coverage_a);
  if (!rules.length) return limitHit || reason("silent", "coverage", "The guide does not say about Coverage A.", null);
  rules.sort((a, b) => String(b.sourceDate || "").localeCompare(String(a.sourceDate || "")));
  const rule = rules.find((r) => r.status === "live") || rules[0];
  const min = minCoverage(rule.conditions, input.county, input.triCounty);
  if (min == null) return limitHit || reason("unknown", "coverage", STRINGS.needCounty, rule);
  if (input.coverageA != null && input.coverageA < min) {
    return reason(rule.status === "live" ? "fail" : "soft", "coverage", `${rule.carrier || "They"} needs Coverage A of at least ${money(min)} in ${input.county || (input.triCounty ? "the three south Florida counties" : "this county")}. You entered ${money(input.coverageA)}.`, rule);
  }
  if (limitHit && limitHit.effect === "fail") return limitHit;
  if (limitHit) return limitHit;
  const place = input.county || (input.triCounty ? "the three south Florida counties" : "this county");
  if (input.coverageA == null) return reason("unknown", "coverage", `${rule.carrier || "They"} needs Coverage A of at least ${money(min)} in ${place}.`, rule);
  return reason(rule.status === "live" ? "pass" : "soft", "coverage", `Coverage A of ${money(input.coverageA)} meets the ${money(min)} minimum in ${place}.`, rule);
}

function judgeLimits(input, rules) {
  if (input.coverageA == null) return null;
  const live = rules.filter((rule) => rule.status === "live" && !rule.conditions.note_only && (rule.conditions.bind_max != null || rule.conditions.eligible_max != null));
  if (!live.length) return null;
  const newest = (list) => [...list].sort((a, b) => String(b.sourceDate || "").localeCompare(String(a.sourceDate || "")))[0];
  const cap = newest(live.filter((rule) => rule.conditions.eligible_max != null));
  const bind = newest(live.filter((rule) => rule.conditions.bind_max != null));
  const amount = input.coverageA;
  const older = (cap && cap.conditions.older) || (bind && bind.conditions.older) || "";
  if (cap && amount > Number(cap.conditions.eligible_max)) {
    return reason("fail", "coverage", `${cap.conditions.over_text || cap.text} ${older}`.trim(), cap);
  }
  if (bind && amount > Number(bind.conditions.bind_max)) {
    return reason("soft", "coverage", `${bind.conditions.over_text || bind.text} ${older}`.trim(), bind);
  }
  if (bind) return reason("pass", "coverage", `${bind.text} ${bind.conditions.older && !bind.text.includes(bind.conditions.older) ? bind.conditions.older : ""}`.trim(), bind);
  if (cap) return reason("pass", "coverage", cap.text, cap);
  return null;
}

function judgeHazards(input, live, drafts) {
  const hazards = new Set(input.hazards || []);
  if (input.pool === "yes") hazards.add("pool");
  if (input.trampoline === "yes") hazards.add("trampoline");
  if (input.dog === "yes") hazards.add("dog");
  const rules = [...live, ...drafts].filter((r) => r.conditions.hazards_excluded);
  for (const rule of rules) {
    const hit = (rule.conditions.hazards_excluded || []).find((h) => hazards.has(h));
    if (hit) {
      return reason(rule.status === "live" && rule.hard ? "fail" : "soft", "hazard", `They will not take a ${hit.replaceAll("_", " ")}.`, rule);
    }
  }
  if (!hazards.size) return null;
  return reason("silent", "hazard", "The guide does not say about this hazard.", null);
}

function judgePlumbing(input, live, drafts) {
  const value = input.plumbing;
  const rules = [...live, ...drafts].filter((r) => (r.conditions.plumbing_allowed || []).includes(value) || (r.conditions.plumbing_excluded || []).includes(value));
  const allowed = rules.filter((r) => r.status === "live" && (r.conditions.plumbing_allowed || []).includes(value));
  const excluded = rules.filter((r) => r.status === "live" && (r.conditions.plumbing_excluded || []).includes(value));
  const ranked = [...allowed, ...excluded].sort((a, b) => String(b.sourceDate || "").localeCompare(String(a.sourceDate || "")));
  const rule = ranked[0];
  if (rule && (rule.conditions.plumbing_allowed || []).includes(value)) return reason("pass", "plumbing", rule.text, rule);
  if (rule) return reason("fail", "plumbing", rule.text, rule);
  return reason("silent", "plumbing", "The guide does not say about these pipes.", null);
}

function judgeList(value, key, noSentence, silentSentence, live, drafts) {
  const rule = [...live, ...drafts].find((r) => (r.conditions[key] || []).includes(value));
  if (!rule) return reason("silent", key, silentSentence, null);
  return reason(rule.status === "live" && rule.hard ? "fail" : "soft", key, noSentence, rule);
}

function judgeYear(input, live, drafts) {
  const rule = [...live, ...drafts].find((r) => r.conditions.min_year_built != null);
  if (!rule) return reason("silent", "year", "The guide does not say about the year built.", null);
  if (input.yearBuilt < Number(rule.conditions.min_year_built)) {
    return reason(rule.status === "live" ? "fail" : "soft", "year", `The home must be built in ${rule.conditions.min_year_built} or later.`, rule);
  }
  return reason(rule.status === "live" ? "pass" : "soft", "year", `The year built fits this rule.`, rule);
}

function judgeClaims(input, live, drafts) {
  const rule = [...live, ...drafts].find((r) => r.conditions.max_prior_claims);
  if (!rule) return reason("silent", "claims", "The guide does not say about claims.", null);
  const max = Number(rule.conditions.max_prior_claims.count);
  if (input.claims > max) return reason(rule.status === "live" ? "fail" : "soft", "claims", `They allow ${max} claims. You entered ${input.claims}.`, rule);
  return reason(rule.status === "live" ? "pass" : "soft", "claims", "The claims fit this rule.", rule);
}

function evalRule(rule, input, scope) {
  const c = rule.conditions || {};
  if (c.eligible_max != null && !c.note_only && input.coverageA != null) {
    if (input.coverageA > Number(c.eligible_max)) {
      return { effect: "fail", field: "coverage", sentence: `${c.over_text || rule.text} You entered ${money(input.coverageA)}. ${c.older || ""}`.trim() };
    }
    return { effect: "pass", field: "coverage", sentence: rule.text };
  }
  if (c.bind_max != null && !c.note_only && input.coverageA != null) {
    if (input.coverageA > Number(c.bind_max)) {
      return { effect: "soft", field: "coverage", sentence: `${c.over_text || rule.text} ${c.older || ""}`.trim() };
    }
    return { effect: "pass", field: "coverage", sentence: rule.text };
  }
  if (c.seasonal_primary_ok && (input.occupancy === "seasonal" || input.occupancy === "secondary")) {
    return { effect: "pass", field: "occupancy", sentence: rule.text };
  }
  if (c.central_alarm_above != null && input.coverageA != null && input.coverageA > Number(c.central_alarm_above)) {
    return { effect: "soft", field: "alarm", sentence: rule.text };
  }
  if (rule.ruleType === "appetite_no") {
    if (appetiteHits(rule, input)) return { effect: "fail", field: "line", sentence: appetiteSentence(rule.carrier, rule, false) };
    if (needsOccupancy(rule) && !input.occupancy && scope === "full") return { effect: "unknown", field: "occupancy", sentence: "Tell us who lives there." };
    return { effect: "na", field: "line", sentence: "" };
  }
  if (rule.ruleType === "appetite_yes") {
    if (appetiteHits(rule, input)) return { effect: "pass", field: "line", sentence: appetiteSentence(rule.carrier, rule, true) };
    if (needsOccupancy(rule) && !input.occupancy && scope === "full") return { effect: "unknown", field: "occupancy", sentence: "Tell us who lives there." };
    return { effect: "na", field: "line", sentence: "" };
  }
  if (rule.ruleType === "submission_requirement" || rule.ruleType === "underwriting_note") {
    return { effect: "info", field: "note", sentence: rule.text };
  }
  if (c.min_coverage_a) {
    if (!input.county && !input.triCounty && c.min_coverage_a.counties) {
      return scope === "full" ? { effect: "unknown", field: "coverage", sentence: STRINGS.needCounty } : { effect: "na", field: "coverage", sentence: "" };
    }
    const min = minCoverage(c, input.county, input.triCounty);
    if (min == null) return { effect: "na", field: "coverage", sentence: "" };
    if (input.coverageA == null) {
      return scope === "full"
        ? { effect: "unknown", field: "coverage", sentence: `They need Coverage A of at least ${money(min)}. ${STRINGS.coverageGloss}` }
        : { effect: "na", field: "coverage", sentence: "" };
    }
    const place = input.county || "this county";
    if (input.coverageA < min) {
      return { effect: "fail", field: "coverage", sentence: `${rule.carrier} needs Coverage A of at least ${money(min)} in ${place}. You entered ${money(input.coverageA)}.` };
    }
    return { effect: "pass", field: "coverage", sentence: `Coverage A of ${money(input.coverageA)} is enough in ${place}.` };
  }
  if (c.coverage_a_pct_of_replacement_cost || c.coverage_a_pct_of_rc) {
    if (scope === "full" && input.rebuildCost == null) {
      return { effect: "unknown", field: "rebuild", sentence: `${STRINGS.needRebuild} ${STRINGS.rebuildGloss}` };
    }
    return { effect: "na", field: "rebuild", sentence: "" };
  }
  if (c.max_roof_age || c.max_roof_age_any != null) {
    if (input.roofAge == null) {
      return scope === "full" ? { effect: "unknown", field: "roof", sentence: "Tell us the roof age to be sure." } : { effect: "na", field: "roof", sentence: "" };
    }
    return roofEffect(rule, input);
  }
  if (c.occupancy_excluded || c.occupancy_allowed) {
    if (!input.occupancy) {
      return scope === "full" ? { effect: "unknown", field: "occupancy", sentence: "Tell us who lives there." } : { effect: "na", field: "occupancy", sentence: "" };
    }
    const bad = c.occupancy_excluded || [];
    const ok = c.occupancy_allowed || [];
    if (bad.includes(input.occupancy) || (ok.length && !ok.includes(input.occupancy))) {
      return { effect: "fail", field: "occupancy", sentence: occupancyNo(rule, input.occupancy) };
    }
    return { effect: "pass", field: "occupancy", sentence: "Who lives there fits this rule." };
  }
  if (c.wiring_excluded && input.wiring) {
    if ((c.wiring_excluded || []).some((t) => wireCovers(t, input.wiring))) {
      return { effect: rule.hard ? "fail" : "soft", field: "wiring", sentence: `They will not take ${wireWord(input.wiring)}.` };
    }
  }
  if (c.max_water_heater_age != null && input.waterHeaterAge != null) {
    if (input.waterHeaterAge > Number(c.max_water_heater_age)) {
      return { effect: "fail", field: "water", sentence: `The water heater must be ${c.max_water_heater_age} years old or less. This one is ${input.waterHeaterAge}.` };
    }
    return { effect: "pass", field: "water", sentence: "The water heater age fits this rule." };
  }
  if (c.prior_insurance && input.priorInsurance === "none") {
    if (c.prior_insurance === "required") return { effect: rule.hard ? "fail" : "soft", field: "prior", sentence: "They will not take a home with no prior coverage." };
    if (c.prior_insurance === "refer") return { effect: "soft", field: "prior", sentence: "Ask them first. There is no prior coverage." };
  }
  if (c.min_year_built != null && input.yearBuilt != null) {
    if (input.yearBuilt < Number(c.min_year_built)) return { effect: "fail", field: "year", sentence: `The home must be built in ${c.min_year_built} or later.` };
    return { effect: "pass", field: "year", sentence: "The year built fits this rule." };
  }
  if (c.hazards_excluded) {
    const hazards = new Set(input.hazards || []);
    if (input.pool === "yes") hazards.add("pool");
    if (input.trampoline === "yes") hazards.add("trampoline");
    if (input.dog === "yes") hazards.add("dog");
    const hit = c.hazards_excluded.find((h) => hazards.has(h));
    if (hit) return { effect: "fail", field: "hazard", sentence: `They will not take a ${hit.replaceAll("_", " ")}.` };
    if (scope === "full" && !input.pool && !input.trampoline && !input.dog && c.hazards_excluded.length) {
      return { effect: "na", field: "hazard", sentence: "" };
    }
  }
  return { effect: "na", field: "other", sentence: "" };
}

function roofEffect(rule, input) {
  if (!input.roofTypeKnown || !input.roofType || input.roofType === "unknown") {
    return { effect: "unknown", field: "roof", sentence: `${STRINGS.roofTypePrompt} ${STRINGS.roofTypeMore}` };
  }
  const max = roofLimit(rule.conditions.max_roof_age, input.roofType);
  if (max == null) return { effect: "unknown", field: "roof", sentence: "The guide does not say about this roof type." };
  const word = ROOF_WORD[input.roofType] || "roof";
  if (input.roofAge > max) return { effect: "fail", field: "roof", sentence: `A ${word} roof can be up to ${max} years old. This roof is ${input.roofAge}. That is too old.` };
  return { effect: "pass", field: "roof", sentence: `A ${word} roof can be up to ${max} years old. This roof is ${input.roofAge}. That is ok.` };
}

function appetiteHits(rule, input) {
  if (input.line && rule.line !== input.line && rule.line !== "*") return false;
  const bad = rule.conditions.occupancy_excluded || [];
  const ok = rule.conditions.occupancy_allowed || [];
  if (!bad.length && !ok.length) return true;
  if (!input.occupancy) return false;
  if (bad.length) return bad.includes(input.occupancy);
  return ok.includes(input.occupancy);
}

function needsOccupancy(rule) {
  return (rule.conditions.occupancy_excluded || []).length || (rule.conditions.occupancy_allowed || []).length;
}

function appetiteSentence(name, rule, yes) {
  const who = name || rule.carrier || "They";
  if (rule.line === "BOP") {
    return yes
      ? `${who} will write a BOP. ${STRINGS.bopGloss}`
      : `${who} will not write a BOP. ${STRINGS.bopGloss}`;
  }
  if (rule.line === "flood" && (rule.conditions.occupancy_excluded || []).includes("tenant")) {
    return `${who} will not take flood when a renter lives there. They only take a home the owner lives in.`;
  }
  if (rule.line === "flood" && yes) {
    return `${who} will take this flood. ${STRINGS.nfipGloss}`;
  }
  return yes ? `${who} will take this ${lineWord(rule.line)}.` : `${who} will not take this ${lineWord(rule.line)}.`;
}

function lineWord(line) {
  return {
    HO3: "home",
    HO6: "condo",
    HO4: "renters policy",
    DP3: "rental house",
    flood: "flood policy",
    BOP: "business package",
    GL: "liability policy",
    "commercial property": "business building",
  }[line] || "policy";
}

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
  "plumbing_allowed",
  "panel_excluded",
  "hazards_excluded",
  "max_prior_claims",
  "bind_max",
  "eligible_max",
  "central_alarm_above",
  "seasonal_primary_ok",
];

function fieldKey(rule) {
  const c = rule.conditions || {};
  const keys = FIELD_KEYS.filter((key) => c[key] != null);
  if (!keys.length) return "";
  return `${rule.line}|${keys.join("|")}`;
}

function preferNewer(rules) {
  const best = new Map();
  for (const rule of rules) {
    if (rule.status !== "live") continue;
    const key = fieldKey(rule);
    if (!key) continue;
    const prev = best.get(key);
    if (!prev || String(rule.sourceDate || "") > String(prev.sourceDate || "")) best.set(key, rule);
  }
  return rules.filter((rule) => {
    if (rule.status !== "live") return true;
    const key = fieldKey(rule);
    if (!key) return true;
    const winner = best.get(key);
    if (!winner || winner === rule) return true;
    return String(winner.sourceDate || "") <= String(rule.sourceDate || "");
  });
}

function lineOk(rule, line) {
  if (!line) return true;
  if (rule.line === line || rule.line === "*") return true;
  return false;
}

function sameName(a, b) {
  return String(a || "").toLowerCase() === String(b || "").toLowerCase();
}

function normalizeRule(rule) {
  return {
    ...rule,
    conditions: asObj(rule.conditions),
    ruleType: rule.ruleType || rule.rule_type,
    sourceKind: rule.sourceKind || rule.source_kind,
    sourceDate: rule.sourceDate || rule.source_date || "",
    sourceLabel: rule.sourceLabel || rule.source_label || "",
    sourceUrl: rule.sourceUrl || rule.source_url || "",
    lastVerified: rule.lastVerified || rule.last_verified || "",
    sourceSender: rule.sourceSender || rule.source_sender || "",
    sourceSubject: rule.sourceSubject || rule.source_subject || "",
    quote: rule.quote || "",
  };
}

function addReason(reasons, effect, field, sentence, rule) {
  if (!sentence) return;
  if (reasons.some((row) => row.effect === effect && row.field === field && row.sentence === sentence)) return;
  reasons.push(reason(effect, field, sentence, rule));
}

function olderClause(text) {
  const match = String(text || "").match(/An older guide from .+? We use the newer one\./);
  return match ? match[0] : "";
}

function reason(effect, field, sentence, rule) {
  const note = olderClause(rule?.text);
  const full = note && !String(sentence || "").includes("We use the newer one") ? `${sentence} ${note}` : sentence;
  return {
    effect,
    field,
    sentence: scrubSentence(full),
    from: rule ? citationLine({ ...rule, sourceDate: rule.sourceDate || rule.lastVerified }) : "",
    url: rule?.sourceUrl || "",
    confidence: rule ? confidenceWords(rule) : "",
    ruleId: rule?.id || "",
    status: rule?.status || "",
    sourceKind: rule?.sourceKind || "",
    sourceLabel: rule?.sourceLabel || "",
    sourceDate: rule?.sourceDate || rule?.lastVerified || "",
    page: rule?.page || "",
  };
}

function scrubSentence(s) {
  return s;
}

function card(carrier, bucket, reasons, extra = {}) {
  const clean = reasons.filter((r) => r.sentence);
  const top = clean.find((r) => r.ruleId) || clean[0];
  const rule = (carrier.rules || []).find((r) => r.id === top?.ruleId);
  return {
    id: carrier.id,
    name: carrier.name,
    type: carrier.type,
    bucket,
    reasons: clean,
    confidence: rule?.confidence || (extra.sheetOnly ? "LOW" : "MEDIUM"),
    confidenceWords: top?.confidence || (extra.sheetOnly ? STRINGS.notSureList : STRINGS.notChecked),
    portal: carrier.portalUrl || "",
    email: carrier.submissionEmail || "",
    docs: docsFrom(carrier.rules),
    verify: Boolean(carrier.conflict),
    passCount: extra.passCount || clean.filter((r) => r.effect === "pass").length,
    sheetOnly: Boolean(extra.sheetOnly),
    silent: Boolean(extra.silent),
    notes: carrier.notes || "",
  };
}

function docsFrom(rules) {
  const docs = [];
  for (const rule of rules || []) {
    const c = asObj(rule.conditions);
    for (const d of c.required_docs || []) docs.push(d);
  }
  return [...new Set(docs)];
}

export function summarizeGroups(result, input) {
  const banner = [];
  if (input.roofAge != null && input.asked?.roofType && !input.roofTypeKnown) {
    banner.push(STRINGS.roofTip);
  }
  return banner;
}

export { STRINGS };
