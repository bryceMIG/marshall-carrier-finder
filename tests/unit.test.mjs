import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { STRINGS, answerTemplates, uiSentences } from "../src/lib/copy.mjs";
import { judgeAll } from "../src/lib/evaluate.mjs";
import { extractPageRules } from "../src/lib/extract.mjs";
import { parseFacts, solarRoofHits, solarRoofVerdict } from "../src/lib/facts.mjs";
import { gateDecision, isMarshallEmail, staffResponse } from "../src/lib/gate.mjs";
import { fleschKincaid, gradeBlock } from "../src/lib/readability.mjs";

const FACTS = "this house has a 16 year old roof, 21 year old water heater and no prior coverage. who will take it?";

test("staff gate rejects anyone outside the office", async () => {
  assert.equal(isMarshallEmail("bryce@marshallig.com"), true);
  assert.equal(isMarshallEmail("Bryce@Marshallig.com"), true);
  assert.equal(isMarshallEmail("agent@marshallig.com"), true);
  assert.equal(isMarshallEmail("a@gmail.com"), false);
  assert.equal(isMarshallEmail("a@marshallig.com.evil.com"), false);
  assert.equal(isMarshallEmail(""), false);
  assert.equal(isMarshallEmail("marshallig.com"), false);
  assert.equal(gateDecision({ verified: true, email: "a@gmail.com", kind: "person" }).ok, false);
  assert.equal(gateDecision({ verified: true, email: "", kind: "person" }).ok, false);
  assert.equal(gateDecision({ verified: false, email: "bryce@marshallig.com", kind: "person" }).ok, false);
  assert.equal(gateDecision({ verified: true, email: "", kind: "key" }).ok, false);
  assert.equal(gateDecision({ verified: true, email: "bryce@marshallig.com", kind: "person" }).viewer.role, "admin");
  assert.equal(gateDecision({ verified: true, email: "jay@marshallig.com", kind: "person" }).viewer.role, "admin");
  assert.equal(gateDecision({ verified: true, email: "sm@marshallig.com", kind: "person" }).viewer.role, "admin");
  assert.equal(gateDecision({ verified: true, email: "agent@marshallig.com", kind: "person" }).viewer.role, "agent");
  const response = staffResponse();
  assert.equal(response.status, 403);
  assert.match(await response.text(), /Marshall staff only/);
});

test("multi-fact questions parse every fact", () => {
  const main = parseFacts(FACTS);
  assert.equal(main.input.line, "HO3");
  assert.equal(main.input.roofAge, 16);
  assert.equal(main.input.roofTypeKnown, false);
  assert.equal(main.input.waterHeaterAge, 21);
  assert.equal(main.input.priorInsurance, "none");
  assert.equal(main.intent, "who");
  assert.ok(main.factKeys.includes("roof"));
  assert.ok(main.factKeys.includes("waterHeater"));
  assert.ok(main.factKeys.includes("prior"));

  const shingle = parseFacts("16 year old shingle roof and a diving board. who will take it in Broward?");
  assert.equal(shingle.input.roofAge, 16);
  assert.equal(shingle.input.roofType, "shingle");
  assert.equal(shingle.input.roofTypeKnown, true);
  assert.ok(shingle.input.hazards.includes("diving_board"));
  assert.equal(shingle.input.county, "Broward");
  assert.equal(shingle.intent, "who");

  const flood = parseFacts("Flood for a tenant-occupied duplex with no prior coverage. who will take it?");
  assert.equal(flood.input.line, "flood");
  assert.equal(flood.input.occupancy, "tenant");
  assert.equal(flood.input.priorInsurance, "none");

  const wire = parseFacts("This home has single strand aluminum wiring and a 20 year old water heater. who will take it?");
  assert.equal(wire.input.line, "HO3");
  assert.equal(wire.input.wiring, "single_strand_aluminum");
  assert.equal(wire.input.waterHeaterAge, 20);

  const tesla = parseFacts("who takes a tesla roof");
  assert.equal(tesla.input.roofProduct, "solar");
  assert.equal(tesla.intent, "who");
  assert.deepEqual(tesla.factKeys, ["roofProduct"]);
});

test("a tesla roof line is a no only when the guide says so", () => {
  assert.equal(solarRoofVerdict("Solar roof systems (e.g. Tesla roofs) are ineligible."), "no");
  assert.equal(solarRoofVerdict("No Tesla Solar Roofs, including those with Tesla batteries."), "no");
  assert.equal(solarRoofVerdict("Solar tiles, shingles or solar roof systems are not eligible."), "no");
  const monarch = "Ineligible Roof Coverings: See page 36. Integrated roof covering that include Photo-voltaic cells. This includes all Solar Roof Tiles of any manufacture without prior underwriting approval.";
  assert.equal(solarRoofVerdict(monarch), "maybe");
  assert.equal(solarRoofVerdict("Coverage for solar panels, solar roofs or solar water heating systems."), null);
  assert.equal(solarRoofVerdict("Tesla Solar Panels allowed but there was no way to account for them."), null);
  assert.equal(solarRoofVerdict("Tesla Roadster, All Performance trims"), null);
  assert.equal(solarRoofVerdict("This includes all Solar Roof Tiles of any manufacture without prior underwriting approval."), "maybe");
  assert.equal(solarRoofVerdict("acceptable. Tesla Roofs refer to UW."), "maybe");
  const hits = solarRoofHits("Solar Panels are accepted as long as they are permanently installed.\nacceptable. When completing an RCE, include the solar panels. Solar Shingles (i.e.\nTesla roofs) not eligible");
  assert.ok(hits.some((hit) => hit.verdict === "no"));
  assert.equal(hits.some((hit) => hit.verdict === "yes"), false);
});

test("years of roof life left are not a roof age limit", () => {
  const life = extractPageRules({
    text: "Roofs with more than 1 layer of shingles, patched roofing or less than 5 years remaining life",
    needsCheck: false,
    confidence: "HIGH",
    lines: ["HO3"],
    sourceKind: "guide",
    sourceDate: "2026-10-01",
    isLatest: true,
  });
  assert.equal(life.some((rule) => rule.conditions.max_roof_age), false);
  const age = extractPageRules({
    text: "Shingles: 20 years or less",
    needsCheck: false,
    confidence: "HIGH",
    lines: ["HO3"],
    sourceKind: "guide",
    sourceDate: "2026-10-01",
    isLatest: true,
  });
  assert.ok(age.some((rule) => rule.conditions.max_roof_age?.shingle === 20));
});

test("guide lines become rules only when the line is clear", () => {
  const wiring = extractPageRules({
    text: "No knob & tube or aluminum wiring",
    needsCheck: false,
    confidence: "HIGH",
    lines: ["HO3"],
    sourceKind: "guide",
    sourceDate: "2025-06-01",
    isLatest: true,
  });
  assert.ok(wiring.some((rule) => rule.status === "live" && rule.conditions.wiring_excluded?.includes("aluminum")));

  const siding = extractPageRules({
    text: "Aluminum siding is allowed on this home.",
    needsCheck: false,
    lines: ["HO3"],
    sourceKind: "guide",
    isLatest: true,
  });
  assert.equal(siding.length, 0);

  const roof = extractPageRules({
    text: "Shingle roofs: 15 years or less.\nArchitectural shingle: 20 years or less.",
    needsCheck: false,
    confidence: "HIGH",
    lines: ["HO3"],
    sourceKind: "guide",
    isLatest: true,
  });
  const ages = roof.find((rule) => rule.conditions.max_roof_age);
  assert.equal(ages?.conditions.max_roof_age.shingle, 15);
  assert.equal(ages?.status, "live");

  const water = extractPageRules({
    text: "Water heaters less than 15 years unless the unit is in the garage.",
    needsCheck: false,
    lines: ["HO3"],
    sourceKind: "guide",
    isLatest: true,
  });
  assert.equal(water[0]?.status, "draft");

  const vacant = extractPageRules({
    text: "INELIGIBLE\nVacant homes.",
    needsCheck: false,
    lines: ["DP3"],
    sourceKind: "guide",
    isLatest: true,
    confidence: "HIGH",
  });
  assert.ok(vacant.some((rule) => rule.conditions.occupancy_excluded?.includes("vacant") && rule.status === "live"));

  const notMin = extractPageRules({
    text: "For coverage amounts greater than $750,000, the factor is determined by the formula.\nCoverage A maximum: $2,500,000.",
    needsCheck: false,
    lines: ["HO3"],
    sourceKind: "guide",
    isLatest: true,
  });
  assert.equal(notMin.length, 0);
  const realMin = extractPageRules({
    text: "$100,000 minimum Coverage A in all coastal territories",
    needsCheck: false,
    lines: ["HO3"],
    sourceKind: "guide",
    isLatest: true,
    confidence: "HIGH",
  });
  assert.equal(realMin[0]?.conditions.min_coverage_a.default, 100000);
  assert.equal(realMin[0]?.status, "live");

  const draft = extractPageRules({
    text: "No aluminum wiring.",
    needsCheck: true,
    lines: ["HO3"],
    sourceKind: "guide",
    isLatest: true,
  });
  assert.equal(draft[0]?.status, "draft");
});

test("unknown roof type is never a no, and a low list cannot say yes", () => {
  const roof = judgeAll(
    [{
      name: "AAA",
      rules: [{
        id: "roof",
        status: "live",
        hard: true,
        line: "HO3",
        ruleType: "eligibility_requirement",
        confidence: "HIGH",
        sourceKind: "guide",
        sourceDate: "2025-06-01",
        sourceLabel: "AAA home guide",
        conditions: { max_roof_age: { shingle: 15 } },
      }],
      guides: [{ lines: ["HO3"] }],
    }],
    {
      line: "HO3",
      roofAge: 16,
      roofType: "unknown",
      roofTypeKnown: false,
      factKeys: ["roof"],
      asked: { roof: true, roofType: true },
    },
    "stated",
  );
  assert.equal(roof.no.length, 0);
  assert.match(roof.maybe[0].reasons[0].sentence, /roof type/i);

  const stand = judgeAll(
    [{
      name: "Stand",
      rules: [
        {
          id: "cov",
          status: "live",
          hard: true,
          line: "HO3",
          ruleType: "eligibility_requirement",
          confidence: "HIGH",
          sourceKind: "agency_rule",
          sourceDate: "2026-12-14",
          sourceLabel: "Agency rule (Bryce)",
          conditions: { min_coverage_a: { default: 500000, counties: { Broward: 750000 } } },
        },
        {
          id: "rc",
          status: "live",
          hard: true,
          line: "HO3",
          ruleType: "eligibility_requirement",
          confidence: "HIGH",
          sourceKind: "agency_rule",
          sourceDate: "2026-12-14",
          conditions: { coverage_a_pct_of_replacement_cost: { min: 100, max: 125 } },
        },
      ],
      guides: [{ lines: ["HO3"] }],
    }],
    { line: "HO3", county: "Broward", coverageA: 600000, factKeys: [], asked: {}, roofTypeKnown: false },
    "full",
  );
  assert.equal(stand.no[0].name, "Stand");
  const sentence = stand.no[0].reasons.map((r) => r.sentence).join(" ");
  assert.match(sentence, /\$750,000/);
  assert.match(sentence, /\$600,000/);

  const sheet = judgeAll(
    [{
      name: "Old List",
      rules: [{
        id: "sheet",
        status: "draft",
        sourceKind: "logins_sheet",
        line: "HO3",
        ruleType: "appetite_yes",
        confidence: "LOW",
        conditions: {},
        text: "yes",
      }],
      guides: [],
    }],
    { line: "HO3", factKeys: [], asked: {} },
    "full",
  );
  assert.equal(sheet.yes.length, 0);
  assert.equal(sheet.no.length, 0);
  assert.equal(sheet.maybe[0].sheetOnly, true);
});

test("screen words stay easy to read", () => {
  const ui = gradeBlock(uiSentences().filter((s) => s !== STRINGS.fallback));
  const answers = gradeBlock(answerTemplates().filter((s) => s !== STRINGS.fallback));
  const fallback = fleschKincaid(STRINGS.fallback);
  console.log(`readability ui=${ui?.toFixed(2)} answers=${answers?.toFixed(2)} fallback=${fallback?.toFixed(2)}`);
  assert.ok(ui != null && ui <= 6, `ui grade ${ui}`);
  assert.ok(answers != null && answers <= 6, `answer grade ${answers}`);
  assert.equal(STRINGS.fallback, "Not in our guides. Verify with the carrier's underwriter.");
});

test("the home page can take one question and no box is required", () => {
  const page = readFileSync("src/app/page.js", "utf8");
  assert.match(page, /name="q"/);
  assert.match(page, /who takes a tesla roof/);
  assert.doesNotMatch(page, /required/);
});

test("the app has no document upload", () => {
  const banned = /type=["']file["']|tesseract|unpdf|pdf-lib|wind mit|4-point|drop-?zone|dropzone/i;
  const hits = [];
  walk("src", (file) => {
    if (!/\.(js|mjs|css|svg)$/.test(file)) return;
    const text = readFileSync(file, "utf8");
    if (banned.test(text)) hits.push(file);
  });
  assert.deepEqual(hits, []);
});

function walk(dir, visit) {
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    if (statSync(file).isDirectory()) walk(file, visit);
    else visit(file);
  }
}
