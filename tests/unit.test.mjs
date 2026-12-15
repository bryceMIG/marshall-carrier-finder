import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { STRINGS, answerTemplates, uiSentences } from "../src/lib/copy.mjs";
import { judgeAll } from "../src/lib/evaluate.mjs";
import { findCloseCarrier, pairWithCurrent, withOlderNote } from "../src/lib/intake.mjs";
import { extractPageRules } from "../src/lib/extract.mjs";
import { parseFacts, solarRoofHits, solarRoofVerdict } from "../src/lib/facts.mjs";
import { citationLine, looksLikeCredential } from "../src/lib/format.mjs";
import { safeBack, writeAllowed } from "../src/lib/same-origin.mjs";
import {
  canonicalAdminName,
  loginBucket,
  nextLimit,
  passwordMatches,
} from "../src/lib/admin-login.mjs";
import { forVisitor, scrubPublicText } from "../src/lib/public-view.mjs";
import { clearSessionCookie, cookieSecure, issueSession, sessionCookie, viewerFromToken } from "../src/lib/session.mjs";
import { fleschKincaid, gradeBlock } from "../src/lib/readability.mjs";

const FACTS = "this house has a 16 year old roof, 21 year old water heater and no prior coverage. who will take it?";

test("admin login uses a signed cookie and locks out wrong passwords", async () => {
  assert.equal(canonicalAdminName(" bryce "), "Bryce");
  assert.equal(canonicalAdminName("JAY"), "Jay");
  assert.equal(canonicalAdminName("dan"), "Dan");
  assert.equal(canonicalAdminName("sm"), "");
  assert.equal(canonicalAdminName("agent@marshallig.com"), "");
  const now = 1_000_000;
  let row = null;
  for (let i = 0; i < 4; i += 1) {
    row = nextLimit(row, now);
    assert.equal(row.locked, false);
  }
  row = nextLimit(row, now);
  assert.equal(row.locked, true);
  assert.equal(nextLimit({ fails: 0, lockUntil: now + 1000 }, now).locked, true);
  const kept = loginBucket("abcdefghijklmnopqrst");
  assert.equal(kept.minted, false);
  assert.equal(kept.key, "abcdefghijklmnopqrst");
  const minted = loginBucket("203.0.113.8");
  assert.equal(minted.minted, true);
  assert.notEqual(minted.key, "203.0.113.8");
  assert.doesNotMatch(readFileSync("src/lib/admin-login.mjs", "utf8"), /x-forwarded-for/i);
  assert.doesNotMatch(readFileSync("src/app/api/auth/admin/route.js", "utf8"), /x-forwarded-for/i);
  const shown = forVisitor({
    text: "From: Agency rule (Bryce). Quote: secret. https://mail.google.com/mail/u/?authuser=bryce@marshallig.com Message 1a135a1966fd0806.",
    groups: { yes: [], maybe: [], no: [{ name: "AAA", email: "a@b.com", reasons: [{ sentence: "No.", from: "From: Agency rule (Bryce).", sourceKind: "agency_rule", sourceDate: "2026-10-13", url: "https://mail.google.com/x" }] }] },
  });
  assert.doesNotMatch(shown.text, /bryce@marshallig.com|https:|Quote:/i);
  assert.match(shown.groups.no[0].reasons[0].from, /Office rule/);
  assert.equal(shown.groups.no[0].email, "");
  assert.equal(shown.groups.no[0].reasons[0].url, "");
  assert.doesNotMatch(scrubPublicText("see bryce@marshallig.com"), /@/);
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "correct horse";
  assert.equal(passwordMatches("correct horse"), true);
  assert.equal(passwordMatches("wrong"), false);
  assert.equal(passwordMatches(""), false);
  if (previous === undefined) delete process.env.ADMIN_PASSWORD;
  else process.env.ADMIN_PASSWORD = previous;

  const secret = "test-secret-test-secret-test-secret";
  const token = await issueSession("Bryce", secret);
  const viewer = await viewerFromToken(token, secret);
  assert.equal(viewer.role, "admin");
  assert.equal(viewer.name, "Bryce");
  assert.equal(await viewerFromToken(token, "other-secret-other-secret-other"), null);
  assert.equal(await viewerFromToken(await issueSession("Pat", secret), secret), null);

  const published = { headers: { get: (name) => (name === "host" ? "internal.provider" : "") } };
  assert.equal(cookieSecure(published), true);
  const local = { headers: { get: () => "127.0.0.1:3000" } };
  assert.equal(cookieSecure(local), false);
  const cookie = sessionCookie("abc.def", published);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/);
  assert.doesNotMatch(sessionCookie("abc.def", local), /Secure/);
  assert.match(clearSessionCookie(published), /Max-Age=0/);
  const home = readFileSync("src/app/page.js", "utf8");
  const ask = readFileSync("src/app/ask/page.js", "utf8");
  assert.match(home, /method="get"/);
  assert.match(ask, /method="get"/);
  assert.doesNotMatch(home, /api\/auth\/google/);
  assert.doesNotMatch(readFileSync("public/robots.txt", "utf8"), /Allow: \//);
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

  const overMetal = parseFacts("who takes over 40 year metal");
  assert.equal(overMetal.input.roofAge, 41);
  assert.equal(overMetal.input.roofType, "metal");
  assert.equal(overMetal.input.line, "HO3");
  const poly = parseFacts("who takes poly piping?");
  assert.equal(poly.input.plumbing, "polybutylene");
  assert.equal(parseFacts("who takes polybutylene?").input.plumbing, "polybutylene");
  assert.equal(parseFacts("quest pipe").input.plumbing, "polybutylene");
  assert.equal(parseFacts("standing seam roof over 40").input.roofType, "metal");

  const hyphenRoof = parseFacts("16-year-old shingle roof in Broward, HO3");
  assert.equal(hyphenRoof.input.roofAge, 16);
  assert.equal(hyphenRoof.input.roofType, "shingle");
  assert.equal(hyphenRoof.input.line, "HO3");
  assert.equal(hyphenRoof.input.county, "Broward");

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

test("AAA email limits beat the older guide and keep the older date", () => {
  const email = {
    id: "bind",
    status: "live",
    line: "HO3",
    ruleType: "limit",
    confidence: "HIGH",
    sourceKind: "carrier_email",
    sourceDate: "2026-10-13",
    sourceSender: "AAA for Independent Agents (The Auto Club Group), forwarded by Dan Gugino",
    sourceSubject: "Reminder: Underwriting Updates Supporting Ease of Doing Business",
    sourceUrl: "https://mail.google.com/mail/u/?authuser=bryce@marshallig.com#all/1a135a1966fd0806",
    quote: "H3 agent binding authority increased from $1 million to $1.5 million.",
    text: "AAA will bind an HO3 up to $1,500,000. An older guide from July 16, 2025 said coverage over $1,000,000 needs approval. We use the October 13, 2026 email.",
    conditions: {
      bind_max: 1500000,
      over_text: "Ask AAA first. This HO3 is over the $1,500,000 bind limit. It can still be eligible up to $3,000,000.",
      older: "An older guide from July 16, 2025 said coverage over $1,000,000 needs approval. We use the October 13, 2026 email.",
    },
  };
  const cap = {
    ...email,
    id: "cap",
    quote: "H3 eligibility increased from $2 million to $3 million.",
    text: "AAA can take an HO3 up to $3,000,000. An older guide from July 16, 2025 said an HO3 over $1,500,000 is out. We use the October 13, 2026 email.",
    conditions: {
      eligible_max: 3000000,
      over_text: "AAA will not take an HO3 over $3,000,000.",
      older: "An older guide from July 16, 2025 said an HO3 over $1,500,000 is out. We use the October 13, 2026 email.",
    },
  };
  const older = {
    id: "old",
    status: "live",
    line: "HO3",
    ruleType: "limit",
    confidence: "HIGH",
    sourceKind: "carrier_email",
    sourceDate: "2026-08-18",
    text: "AAA targeted HO3 bind authority of $1,500,000.",
    conditions: { bind_max: 1500000, note_only: true, topic: "limits-preview" },
  };
  const carrier = { name: "AAA", rules: [email, cap, older], guides: [{ lines: ["HO3"] }] };
  const mid = judgeAll([carrier], { line: "HO3", coverageA: 2000000, factKeys: ["coverageA"], asked: { coverageA: true } }, "stated");
  assert.equal(mid.no.length, 0);
  assert.equal(mid.maybe[0].name, "AAA");
  const midText = `${mid.maybe[0].reasons[0].sentence} ${mid.maybe[0].reasons[0].from}`;
  assert.match(midText, /October 13, 2026/);
  assert.match(midText, /July 16, 2025/);
  assert.match(midText, /1a135a1966fd0806/);
  assert.match(midText, /H3 agent binding authority increased from \$1 million to \$1\.5 million/);
  const high = judgeAll([carrier], { line: "HO3", coverageA: 4000000, factKeys: ["coverageA"], asked: { coverageA: true } }, "stated");
  assert.equal(high.no[0].name, "AAA");
  const cite = citationLine({
    sourceKind: "carrier_email",
    sourceDate: "2026-08-18",
    sourceSender: "Jay Marshall, passed along by Dan Gugino",
    sourceSubject: "AAA",
    sourceUrl: "https://mail.google.com/mail/u/?authuser=bryce@marshallig.com#all/1a015194d7a3ac5a",
    quote: "Distance to coast requirements, Monroe county restrictions, and Citizens wind pool restrictions to remain in place",
  });
  assert.match(cite, /Jay Marshall/);
  assert.match(cite, /August 18, 2026/);
  assert.match(cite, /Subject: AAA/);
  assert.match(cite, /1a015194d7a3ac5a/);
  assert.match(cite, /Citizens wind pool/);
  const shutter = judgeAll(
    [{
      name: "AAA",
      rules: [{
        id: "shutters",
        status: "live",
        line: "HO3",
        ruleType: "eligibility_requirement",
        confidence: "HIGH",
        sourceKind: "carrier_email",
        sourceDate: "2026-08-18",
        text: "AAA does not need shutters.",
        conditions: { topic: "shutters", shutters_waived_before_year: 1995 },
      }],
      guides: [{ lines: ["HO3"] }],
    }],
    { line: "HO3", factKeys: [], asked: {} },
    "full",
  );
  assert.equal(shutter.yes.length, 0);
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

test("agents get no upload and only admins can add a guide", () => {
  const banned = /tesseract|wind mit|4-point|drop-?zone|dropzone/i;
  const fileInputs = [];
  const bannedHits = [];
  walk("src", (file) => {
    if (!/\.(js|mjs|css|svg)$/.test(file)) return;
    const text = readFileSync(file, "utf8");
    if (banned.test(text)) bannedHits.push(file);
    if (/type=["']file["']/.test(text)) fileInputs.push(file);
  });
  assert.deepEqual(bannedHits, []);
  assert.deepEqual(fileInputs, ["src/app/admin/add/page.js"]);
  const add = readFileSync("src/app/admin/add/page.js", "utf8");
  const home = readFileSync("src/app/page.js", "utf8");
  const ask = readFileSync("src/app/ask/page.js", "utf8");
  assert.match(add, /role !== "admin"/);
  assert.match(add, /value="new"/);
  assert.match(add, /addNewCarrier/);
  assert.doesNotMatch(add, /citizens/i);
  assert.doesNotMatch(readFileSync("src/lib/copy.mjs", "utf8"), /citizens/i);
  assert.match(add, /addStep1/);
  assert.match(add, /addStep2/);
  assert.match(add, /addStep3/);
  assert.doesNotMatch(home, /type=["']file["']/);
  assert.doesNotMatch(ask, /type=["']file["']/);
  const oldRule = { id: "old", status: "live", line: "HO3", text: "Shingle roofs can be up to 20 years old.", source_date: "2024-01-01", conditions: { max_roof_age: { shingle: 20 } } };
  const draft = { id: "new", status: "draft", line: "HO3", text: "Shingle roofs can be up to 10 years old.", source_date: "2026-12-15", conditions: { max_roof_age: { shingle: 10 } } };
  const pairs = pairWithCurrent([draft], [oldRule]);
  assert.equal(pairs[0].old.id, "old");
  assert.match(withOlderNote(draft.text, oldRule), /January 1, 2024/);
  assert.match(withOlderNote(draft.text, oldRule), /We use the newer one/);
  const groups = judgeAll(
    [{
      name: "Sample",
      rules: [
        { ...oldRule, status: "live", ruleType: "eligibility_requirement", confidence: "HIGH", sourceKind: "guide", sourceDate: "2024-01-01", sourceLabel: "Old guide" },
        {
          id: "new",
          status: "live",
          line: "HO3",
          ruleType: "eligibility_requirement",
          confidence: "HIGH",
          sourceKind: "carrier_email",
          sourceDate: "2026-12-15",
          sourceLabel: "New email",
          sourceSender: "Underwriting",
          sourceSubject: "Roof update",
          text: withOlderNote(draft.text, oldRule),
          conditions: { max_roof_age: { shingle: 10 } },
        },
      ],
      guides: [{ lines: ["HO3"] }],
    }],
    { line: "HO3", roofAge: 16, roofType: "shingle", roofTypeKnown: true, factKeys: ["roof"], asked: { roof: true, roofType: true } },
    "stated",
  );
  assert.equal(groups.no[0].name, "Sample");
  assert.match(groups.no[0].reasons[0].sentence, /10 years/);
  assert.match(groups.no[0].reasons[0].sentence, /January 1, 2024/);
  assert.match(groups.no[0].reasons[0].from, /December 15, 2026/);
  const held = judgeAll(
    [{
      name: "Sample",
      rules: [
        { ...oldRule, status: "live", ruleType: "eligibility_requirement", confidence: "HIGH", sourceKind: "guide", sourceDate: "2024-01-01", sourceLabel: "Old guide" },
        { id: "draft", status: "draft", line: "HO3", ruleType: "eligibility_requirement", confidence: "HIGH", sourceKind: "guide", sourceDate: "2026-12-15", sourceLabel: "Draft", text: "Shingle roofs can be up to 10 years old.", conditions: { max_roof_age: { shingle: 10 } } },
      ],
      guides: [{ lines: ["HO3"] }],
    }],
    { line: "HO3", roofAge: 16, roofType: "shingle", roofTypeKnown: true, factKeys: ["roof"], asked: { roof: true, roofType: true } },
    "stated",
  );
  assert.equal(held.no.length, 0);
  const known = [{ name: "Tower Hill", aliases: [] }, { name: "AAA", aliases: ["Aaa"] }];
  assert.equal(findCloseCarrier("Citizens", known), null);
  assert.equal(findCloseCarrier("Citizens Property Insurance", known), null);
  assert.equal(findCloseCarrier("Tower Hill Insurance", known).match, "Tower Hill");
  assert.equal(findCloseCarrier("Towerhill", known).error, "dup");
  assert.equal(findCloseCarrier("Harbor Test Mutual", known), null);
});

test("write requests keep the allow-list and refuse an address fallback", () => {
  const headers = (map) => ({ get: (name) => map[name.toLowerCase()] ?? null });
  assert.equal(writeAllowed({ headers: headers({ "sec-fetch-site": "same-origin" }) }), true);
  assert.equal(writeAllowed({ headers: headers({ "sec-fetch-site": "none" }) }), true);
  assert.equal(writeAllowed({ headers: headers({ "sec-fetch-site": "cross-site" }) }), false);
  assert.equal(
    writeAllowed({
      headers: headers({
        origin: "https://carrier-finder.apps.grok.bot",
        host: "carrier-finder.apps.grok.bot",
      }),
    }),
    false,
  );
  const back = safeBack({
    headers: headers({
      origin: "https://carrier-finder.apps.grok.bot",
      referer: "https://carrier-finder.apps.grok.bot/admin?x=1",
      host: "internal.provider",
    }),
  });
  assert.equal(back, "/admin?x=1");
  assert.equal(
    safeBack({
      headers: headers({
        referer: "https://carrier-finder.apps.grok.bot/admin",
        host: "carrier-finder.apps.grok.bot",
      }),
    }),
    "/",
  );
});

test("carrier guide text is scannable and holds no client secrets", () => {
  assert.equal(existsSync("data/library.db"), false);
  const files = readdirSync("data/library").sort();
  assert.ok(files.includes("guides.json"));
  assert.ok(files.some((name) => /^pages-\d+\.jsonl$/.test(name)));
  let pages = 0;
  for (const name of files) {
    const path = join("data/library", name);
    const size = statSync(path).size;
    assert.ok(size < 450000, `${name} is ${size} bytes`);
    const text = readFileSync(path, "utf8");
    assert.equal(text.includes("\u0000"), false);
    assert.equal(text.startsWith("SQLite format 3"), false);
    assert.equal(looksLikeCredential(text), false);
    assert.equal(/\b\d{3}-\d{2}-\d{4}\b/.test(text), false);
    if (name.endsWith(".jsonl")) {
      for (const line of text.split("\n")) {
        if (!line) continue;
        const row = JSON.parse(line);
        assert.equal(typeof row.text, "string");
        pages += 1;
      }
    }
  }
  const guides = JSON.parse(readFileSync("data/library/guides.json", "utf8"));
  assert.ok(guides.length >= 300);
  assert.equal(pages, 5125);
  assert.ok(guides.some((guide) => guide.carrier === "Travelers"));
});

function walk(dir, visit) {
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    if (statSync(file).isDirectory()) walk(file, visit);
    else visit(file);
  }
}
