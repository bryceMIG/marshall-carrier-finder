import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { STRINGS } from "../src/lib/copy.mjs";
import { closeDb, sql } from "../src/lib/db.mjs";
import { answerQuestion, clearEngineCache, listCarriers, runFind } from "../src/lib/engine.mjs";
import { mergeForm, parseFacts } from "../src/lib/facts.mjs";
import { looksLikeCredential } from "../src/lib/format.mjs";
import { addGuide, approveGuide, saveFlag, updateRule } from "../src/lib/mutations.mjs";
import { pagesFromPdf } from "../src/lib/pdf-text.mjs";
import { ACTIVE_CARRIERS } from "../src/lib/office-carriers.mjs";
import { saveQuestionPost } from "../src/lib/question-post.mjs";

const admin = { email: "bryce@marshallig.com", role: "admin", sub: "test-admin", stage: "production" };
const agent = { email: "agent@marshallig.com", role: "agent", sub: "test-agent", stage: "production" };
const FACTS = "this house has a 16 year old roof, 21 year old water heater and no prior coverage. who will take it?";

test("acceptance answers", async () => {
  const bop = await answerQuestion("Can Travelers write a BOP?");
  assert.equal(bop.fallback, false);
  assert.match(bop.text, /No, they won't take it/);
  assert.match(bop.text, /Travelers/);
  assert.match(bop.text, /BOP/);
  assert.match(bop.text, /Agency rule \(Bryce\)/);

  const flood = await answerQuestion("Flood for a tenant-occupied duplex?");
  assert.match(flood.text, /No, they won't take it/);
  assert.match(flood.text, /Orion180/);
  assert.match(flood.text, /renter|tenant/i);
  const selective = [...flood.groups.yes, ...flood.groups.maybe].find((c) => c.name === "Selective (NFIP)");
  assert.ok(selective, "Selective (NFIP) should be offered");
  assert.equal(flood.groups.no.some((c) => c.name === "Orion180"), true);

  const min = await answerQuestion("Minimum Coverage A for Stand in Broward?");
  assert.doesNotMatch(min.text, /\bStand\b/);
  const standRow = await sql("select active from carriers where name = 'Stand'");
  assert.equal(standRow[0].active, false);
  const standRule = await sql(
    "select r.text from rules r join carriers c on c.id = r.carrier_id where c.name = 'Stand' and r.text like '%750,000%'",
  );
  assert.ok(standRule.length > 0, "Stand's rule stays stored");

  const names = await listCarriers();
  const parsed = parseFacts("", names.map((c) => ({ name: c.name, aliases: c.aliases })));
  const merged = mergeForm(parsed, { line: "HO3", county: "Broward", coverageA: "600000" });
  const form = await runFind(merged);
  assert.equal([...form.groups.yes, ...form.groups.maybe, ...form.groups.no].some((c) => c.name === "Stand"), false);

  const vacant = await answerQuestion("Who writes a vacant DP3 in Volusia?");
  const vacantOk = vacant.fallback || /From:|guide does not say|vacant/i.test(vacant.text);
  assert.equal(vacantOk, true);
  assert.match(vacant.text, /Citizens/);

  const missing = await answerQuestion("Can anyone write a houseboat with a zipline?");
  assert.equal(missing.fallback, true);
  assert.equal(missing.text, STRINGS.fallback);

  assert.equal(names.some((carrier) => carrier.name === "Citizens"), true);
});

test("multi-fact answers use every fact and do not reject an unknown roof type", async () => {
  const main = await answerQuestion(FACTS);
  assert.equal(main.fallback, false);
  assert.match(main.text, /Yes, they will take it/);
  assert.match(main.text, /Maybe, ask the carrier first/);
  assert.match(main.text, /No, they won't take it/);
  assert.match(main.text, /Tell us the roof type to be sure/);
  for (const card of main.groups.no) {
    const onlyRoof = card.reasons.every((r) => /roof type/i.test(r.sentence));
    assert.equal(onlyRoof, false, card.name);
  }
  assert.ok(main.text.includes("From:") || main.groups.yes.length + main.groups.no.length + main.groups.maybe.length > 0);

  const shingle = await answerQuestion("16 year old shingle roof and a diving board. who will take it in Broward?");
  assert.equal(shingle.fallback, false);
  assert.match(shingle.text, /16|shingle|roof/i);
  assert.match(shingle.text, /Citizens/);

  const flood = await answerQuestion("Flood for a tenant-occupied duplex with no prior coverage. who will take it?");
  assert.equal(flood.groups.no.some((c) => c.name === "Orion180"), true);
  assert.equal(flood.groups.no.some((c) => c.name === "Selective (NFIP)"), false);

  const tesla = await answerQuestion("who takes a tesla roof");
  assert.equal(tesla.fallback, false);
  assert.match(tesla.text, /Tesla roof/);
  assert.ok(tesla.groups.no.length > 0);
  assert.ok(tesla.groups.no.every((card) => card.reasons.some((r) => /Tesla roof/.test(r.sentence) && /page \d+/.test(r.from))));
  assert.equal(tesla.groups.no.some((card) => card.name === "Frontline"), false);

  const wire = await answerQuestion("This home has single strand aluminum wiring and a 20 year old water heater. who will take it?");
  assert.equal(wire.fallback, false);
  assert.match(wire.text, /wiring|water heater/i);
  assert.match(wire.text, /Yes, they will take it|Maybe, ask the carrier first|No, they won't take it/);
});

test("AAA carrier emails win over the older guides", async () => {
  const mid = await answerQuestion("Will AAA take an HO3 with coverage A of $2,000,000?");
  assert.equal(mid.fallback, false);
  assert.equal(mid.groups.no.some((card) => card.name === "AAA"), false);
  const aaa = mid.groups.maybe.find((card) => card.name === "AAA");
  assert.ok(aaa, "AAA should be in the maybe group");
  const midText = `${mid.text} ${aaa.reasons.map((row) => `${row.sentence} ${row.from}`).join(" ")}`;
  assert.match(midText, /October 13, 2026/);
  assert.match(midText, /July 16, 2025/);
  assert.match(midText, /1a135a1966fd0806/);
  assert.match(midText, /Ease of Doing Business/);
  assert.match(midText, /H3 agent binding authority increased from \$1 million to \$1\.5 million/);

  const high = await answerQuestion("Will AAA take an HO3 with coverage A of $4,000,000?");
  assert.equal(high.groups.no.some((card) => card.name === "AAA"), true);
  assert.match(high.text, /\$3,000,000/);
  assert.match(high.text, /October 13, 2026/);

  const shutters = await answerQuestion("Does AAA still require shutters on a home built before 1995 within 3 miles of the coast?");
  assert.match(shutters.text, /August 18, 2026/);
  assert.match(shutters.text, /November 13, 2024/);
  assert.match(shutters.text, /1a015194d7a3ac5a/);
  assert.match(shutters.text, /no longer be required/);
  assert.match(shutters.text, /Jay Marshall/);

  const seasonal = await answerQuestion("Does a seasonal AAA home still need the primary home with AAA?");
  assert.match(seasonal.text, /October 13, 2026/);
  assert.match(seasonal.text, /October 2, 2023/);
  assert.match(seasonal.text, /no longer require the Primary Home to be insured with ACG/);
  assert.match(seasonal.text, /1a135a1966fd0806/);

  const zips = await answerQuestion("Did AAA pause the wind-ineligible zip list?");
  assert.match(zips.text, /paused/i);
  assert.match(zips.text, /Monroe/);
  assert.match(zips.text, /August 18, 2026/);
  assert.match(zips.text, /February 6, 2023/);
  assert.match(zips.text, /Citizens wind pool/);

  const rows = await sql(
    "select id, status, confidence, source_kind, source_sender, source_subject from rules where id like 'aaa-2026-%'",
  );
  assert.ok(rows.length >= 8);
  assert.ok(rows.every((row) => row.status === "live" && row.confidence === "HIGH" && row.source_kind === "carrier_email"));
  assert.ok(rows.some((row) => row.source_sender.startsWith("AAA for Independent Agents")));
  assert.ok(rows.some((row) => row.source_sender.startsWith("Jay Marshall")));
});

test("admin edits are audited and agent flags show up", async () => {
  const before = await sql("select text from rules where id = $1", ["AR-1-travelers-no-bop"]);
  assert.ok(before[0]);
  const edited = before[0].text.endsWith(" .") ? before[0].text.slice(0, -2) : `${before[0].text} .`;
  const saved = await updateRule(admin, "AR-1-travelers-no-bop", { text: edited });
  assert.equal(saved.ok, true);
  const audit = await sql(
    "select action, actor_email from audit_log where entity = 'rule' and entity_id = $1 order by id desc limit 1",
    ["AR-1-travelers-no-bop"],
  );
  assert.equal(audit[0].action, "update");
  assert.equal(audit[0].actor_email, admin.email);
  await updateRule(admin, "AR-1-travelers-no-bop", { text: before[0].text });
  clearEngineCache();

  const flagged = await saveFlag(agent, {
    targetType: "rule",
    targetId: "AR-1-travelers-no-bop",
    note: "accept test flag",
  });
  assert.ok(flagged.id);
  const flags = await sql("select status, agent_email from flags where id = $1", [flagged.id]);
  assert.equal(flags[0].status, "open");
  assert.equal(flags[0].agent_email, agent.email);
  await sql("delete from flags where id = $1", [flagged.id]);

  const preview = await saveFlag({ ...agent, stage: "preview" }, { note: "do not save" });
  assert.equal(preview.preview, true);
});

test("the old list did not bring passwords into the database", async () => {
  const rows = await sql(
    `select text as v from rules
     union all select coalesce(quote, '') from rules
     union all select coalesce(notes, '') from carriers
     union all select name from carriers`,
  );
  const hits = rows.filter((row) => looksLikeCredential(row.v));
  assert.deepEqual(hits.map((row) => String(row.v).slice(0, 80)), []);
  const sheet = await sql("select count(*)::int as n from rules where source_kind = 'logins_sheet' and status = 'live'");
  assert.equal(sheet[0].n, 0);
});

test("an admin can add a draft guide and approve it without deleting the old one", async () => {
  const carrier = await sql(
    `select r.carrier_id, r.text, r.source_date, g.id as guide_id
     from rules r join guides g on g.id = r.guide_id
     where r.status = 'live' and r.conditions::text like '%shingle%'
     order by r.source_date desc limit 1`,
  );
  assert.ok(carrier[0], "need a live shingle rule to compare");
  const beforeGuides = await sql("select count(*)::int as n from guides");
  const oldGuideId = carrier[0].guide_id;
  const body = "Shingle roofs can be up to 10 years old. This is the new roof rule for the home.";
  const agentTry = await addGuide(agent, {
    carrierId: carrier[0].carrier_id,
    date: "2026-12-15",
    sender: "Underwriting Desk",
    subject: "Roof update",
    body,
  });
  assert.equal(agentTry.error, "admin");
  const previewTry = await addGuide({ ...admin, stage: "preview" }, {
    carrierId: carrier[0].carrier_id,
    date: "2026-12-15",
    sender: "Underwriting Desk",
    subject: "Roof update",
    body,
  });
  assert.equal(previewTry.preview, true);
  const added = await addGuide(admin, {
    carrierId: carrier[0].carrier_id,
    date: "2026-12-15",
    sender: "Underwriting Desk",
    subject: "Roof update",
    body,
  });
  assert.equal(added.ok, true);
  try {
    const drafts = await sql("select status, quote, page, source_sender from rules where guide_id = $1", [added.guideId]);
    assert.ok(drafts.length > 0);
    assert.ok(drafts.every((row) => row.status === "draft"));
    assert.match(drafts[0].quote, /10 years old/);
    assert.equal(drafts[0].page, 1);
    assert.equal(drafts[0].source_sender, "Underwriting Desk");
    const guide = await sql("select added_by, approved_by from guides where id = $1", [added.guideId]);
    assert.equal(guide[0].added_by, admin.email);
    assert.equal(guide[0].approved_by, "");
    const approved = await approveGuide(admin, added.guideId);
    assert.equal(approved.ok, true);
    const afterGuides = await sql("select count(*)::int as n from guides");
    assert.equal(afterGuides[0].n, beforeGuides[0].n + 1);
    const oldStill = await sql("select id from guides where id = $1", [oldGuideId]);
    assert.equal(oldStill.length, 1);
    const live = await sql("select status, text, verified_by from rules where guide_id = $1", [added.guideId]);
    assert.equal(live[0].status, "live");
    assert.equal(live[0].verified_by, admin.email);
    assert.match(live[0].text, /We use the newer one/);
    const audit = await sql(
      "select action, actor_email from audit_log where entity = 'guide' and entity_id = $1 order by id",
      [String(added.guideId)],
    );
    assert.deepEqual(audit.map((row) => row.action), ["add", "approve"]);
    assert.equal(audit[0].actor_email, admin.email);
    assert.equal(audit[1].actor_email, admin.email);
    const again = await approveGuide(admin, added.guideId);
    assert.equal(again.error, "approved");
    const pdfBytes = tinyPdf("Shingle roofs can be up to 10 years old.");
    const pages = await pagesFromPdf(pdfBytes);
    assert.match(pages[0].text, /10 years old/);
    const fromPdf = await addGuide(admin, {
      carrierId: carrier[0].carrier_id,
      date: "2026-12-15",
      fileName: "roof-update.pdf",
      fileBytes: pdfBytes,
    });
    assert.equal(fromPdf.ok, true);
    const pdfRules = await sql("select status from rules where guide_id = $1", [fromPdf.guideId]);
    assert.ok(pdfRules.length > 0);
    assert.ok(pdfRules.every((row) => row.status === "draft"));
    await sql("delete from rules where guide_id = $1", [fromPdf.guideId]);
    await sql("delete from guide_pages where guide_id = $1", [fromPdf.guideId]);
    await sql("delete from guides where id = $1", [fromPdf.guideId]);
  } finally {
    await sql("delete from conflicts where rule_a like $1", [`new-${added.guideId}-%`]);
    await sql("delete from rules where guide_id = $1", [added.guideId]);
    await sql("delete from guide_pages where guide_id = $1", [added.guideId]);
    await sql("delete from audit_log where entity = 'guide' and entity_id = $1", [String(added.guideId)]);
    await sql("delete from guides where id = $1", [added.guideId]);
    clearEngineCache();
  }
});

function tinyPdf(sentence) {
  const objects = [];
  const add = (n, body) => objects.push([n, body]);
  add(1, "<< /Type /Catalog /Pages 2 0 R >>");
  add(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  add(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>");
  const stream = `BT /F1 18 Tf 72 720 Td (${sentence}) Tj ET`;
  add(4, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  add(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const out = ["%PDF-1.4\n"];
  const offsets = [0];
  let size = out[0].length;
  for (const [n, body] of objects) {
    offsets.push(size);
    const chunk = `${n} 0 obj\n${body}\nendobj\n`;
    out.push(chunk);
    size += chunk.length;
  }
  const xref = size;
  let tail = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets.slice(1)) tail += `${String(off).padStart(10, "0")} 00000 n \n`;
  tail += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  out.push(tail);
  return Buffer.from(out.join(""), "latin1");
}

test("a new carrier stays out of search until an admin approves its first guide", async () => {
  const name = "Harbor Test Mutual";
  const body = "Shingle roofs can be up to 10 years old. Purple porch rule for this home.";
  const citizensBefore = await sql("select id from carriers where name = 'Citizens'");
  const base = {
    carrierId: "new",
    date: "2026-12-15",
    sender: "Underwriting Desk",
    subject: "First guide",
    body,
  };
  const hidden = await addGuide(admin, { ...base, newCarrier: { name: "Citizens", lines: ["HO3"], note: "" } });
  assert.equal(hidden.error, "dup");
  const citizensAfter = await sql("select id from carriers where name = 'Citizens'");
  assert.equal(citizensAfter.length, citizensBefore.length);
  const dup = await addGuide(admin, { ...base, newCarrier: { name: "Tower Hill Insurance", lines: ["HO3"], note: "" } });
  assert.equal(dup.error, "dup");
  assert.match(dup.match, /Tower Hill/);
  const agentTry = await addGuide(agent, { ...base, newCarrier: { name, lines: ["HO3"], note: "A small note." } });
  assert.equal(agentTry.error, "admin");
  const added = await addGuide(admin, { ...base, newCarrier: { name, lines: ["HO3"], note: "A small note." } });
  assert.equal(added.ok, true);
  try {
    const row = await sql("select active, notes, lines from carriers where id = $1", [added.carrierId]);
    assert.equal(row[0].active, false);
    assert.match(JSON.stringify(row[0].notes), /small note/);
    assert.match(JSON.stringify(row[0].lines), /HO3/);
    clearEngineCache();
    const hiddenList = await listCarriers();
    assert.equal(hiddenList.some((carrier) => carrier.name === name), false);
    const quiet = await answerQuestion("purple porch rule");
    assert.doesNotMatch(quiet.text, /Harbor Test Mutual/);
    const drafts = await sql("select status from rules where guide_id = $1", [added.guideId]);
    assert.ok(drafts.length > 0);
    assert.ok(drafts.every((rule) => rule.status === "draft"));
    const approved = await approveGuide(admin, added.guideId);
    assert.equal(approved.ok, true);
    const live = await sql("select active from carriers where id = $1", [added.carrierId]);
    assert.equal(live[0].active, true);
    clearEngineCache();
    const shown = await listCarriers();
    assert.equal(shown.some((carrier) => carrier.name === name), true);
    const found = await answerQuestion("purple porch rule");
    assert.match(found.text, /Harbor Test Mutual/);
    const rules = await sql("select status from rules where guide_id = $1", [added.guideId]);
    assert.ok(rules.every((rule) => rule.status === "live"));
    const audit = await sql(
      "select action, actor_email from audit_log where entity = 'carrier' and entity_id = $1",
      [String(added.carrierId)],
    );
    assert.equal(audit[0].action, "add");
    assert.equal(audit[0].actor_email, admin.email);
  } finally {
    if (added?.carrierId) {
      await sql("delete from conflicts where carrier_id = $1", [added.carrierId]);
      await sql("delete from rules where carrier_id = $1", [added.carrierId]);
      await sql("delete from guide_pages where guide_id in (select id from guides where carrier_id = $1)", [added.carrierId]);
      await sql("delete from guides where carrier_id = $1", [added.carrierId]);
      await sql("delete from audit_log where entity = 'guide' and entity_id = $1", [String(added.guideId)]);
      await sql("delete from audit_log where entity = 'carrier' and entity_id = $1", [String(added.carrierId)]);
      await sql("delete from carriers where id = $1 and name = $2", [added.carrierId, name]);
    }
    if (!citizensBefore.length) await sql("delete from carriers where name = 'Citizens'");
    await sql("delete from carriers where name = 'Tower Hill Insurance'");
    clearEngineCache();
  }
});

test("a question is saved only by a same-origin POST", async () => {
  const home = readFileSync("src/app/page.js", "utf8");
  const ask = readFileSync("src/app/ask/page.js", "utf8");
  const route = readFileSync("src/app/api/question/route.js", "utf8");
  assert.doesNotMatch(home, /logQuestion/);
  assert.doesNotMatch(ask, /logQuestion/);
  assert.match(home, /method="get"/);
  assert.match(ask, /method="get"/);
  assert.doesNotMatch(home, /api\/question/);
  assert.match(route, /guardWrite/);
  assert.doesNotMatch(route, /export async function GET/);
  const before = await sql("select count(*)::int as n from question_log");
  const getLink = await saveQuestionPost(
    new Request("https://carrier-finder.apps.grok.bot/?q=who+takes+a+tesla+roof+from+a+get+link", { method: "GET" }),
    admin,
  );
  assert.equal(getLink.status, 400);
  const forged = new FormData();
  forged.set("q", "who takes a tesla roof from a get link");
  forged.set("back", "/");
  const refused = await saveQuestionPost(new Request("https://carrier-finder.apps.grok.bot/api/question", {
    method: "POST",
    headers: {
      origin: "https://carrier-finder.apps.grok.bot",
      "sec-fetch-site": "cross-site",
    },
    body: forged,
  }), admin);
  assert.equal(refused.status, 400);
  const openLink = new FormData();
  openLink.set("q", "who takes a tesla roof from a plain link");
  openLink.set("back", "/");
  const missingSite = await saveQuestionPost(new Request("https://carrier-finder.apps.grok.bot/api/question?q=who+takes+a+tesla+roof", {
    method: "POST",
    headers: { origin: "https://carrier-finder.apps.grok.bot" },
    body: openLink,
  }), admin);
  assert.equal(missingSite.status, 400);
  const still = await sql("select count(*)::int as n from question_log where question like '%plain link%' or question like '%get link%'");
  assert.equal(still[0].n, 0);
  const form = new FormData();
  form.set("q", "who takes a tesla roof");
  form.set("back", "/ask");
  form.set("log", "999999");
  const saved = await saveQuestionPost(new Request("https://carrier-finder.apps.grok.bot/api/question", {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin" },
    body: form,
  }), admin);
  assert.equal(saved.status, 303);
  const location = saved.headers.get("location") || "";
  assert.match(location, /\/ask\?/);
  assert.match(location, /q=who\+takes\+a\+tesla\+roof|q=who%20takes%20a%20tesla%20roof/);
  assert.match(location, /log=\d+/);
  assert.doesNotMatch(location, /log=999999/);
  const rows = await sql(
    "select id, question from question_log where question like '%tesla roof%' order by id desc limit 1",
  );
  assert.match(rows[0].question, /tesla roof/);
  await sql("delete from question_log where id = $1", [rows[0].id]);
  const after = await sql("select count(*)::int as n from question_log");
  assert.equal(after[0].n, before[0].n);
});

test("insolvent carriers stay in the library but not in answers", async () => {
  const hidden = [
    "Avatar",
    "Florida Specialty",
    "Gulfstream P&C",
    "Southern Fidelity Insurance Company",
    "St Johns",
    "United P&C",
    "Federated National",
    "Lighthouse",
  ];
  const rows = await sql(
    "select name, active, excluded from carriers where name = any($1::text[]) order by name",
    [hidden],
  );
  assert.equal(rows.length, hidden.length);
  assert.ok(rows.every((row) => row.active === false && row.excluded === false));
  const guides = await sql(
    "select count(*)::int as n from guides g join carriers c on c.id = g.carrier_id where c.name = any($1::text[])",
    [hidden],
  );
  assert.ok(guides[0].n > 0);
  clearEngineCache();
  const names = (await listCarriers()).map((carrier) => carrier.name);
  for (const name of hidden) assert.equal(names.includes(name), false);
  const answer = await answerQuestion("who writes a vacant DP3 in Volusia?");
  for (const name of hidden) assert.equal(answer.text.includes(name), false);
  const active = await sql("select name from carriers where excluded = false and active = true order by name");
  assert.deepEqual([...active.map((row) => row.name)].sort(), [...ACTIVE_CARRIERS].sort());
  const citizens = await sql("select excluded, active from carriers where name = 'Citizens'");
  assert.equal(citizens[0].excluded, false);
  assert.equal(citizens[0].active, true);
  const lloyds = await sql("select active from carriers where name = 'Lloyds(Federated)'");
  assert.equal(lloyds[0].active, false);
});

test("free-text questions use cited guide rules", async () => {
  const poly = await answerQuestion("who takes poly piping?", { liveOnly: true });
  for (const name of ["Security First", "Viceroy", "Monarch National"]) {
    const card = poly.groups.yes.find((carrier) => carrier.name === name);
    assert.ok(card, `${name} should be yes for poly pipe`);
    assert.match(card.reasons.map((row) => row.from).join(" "), /page \d+/);
  }
  const metal = await answerQuestion("who takes over 40 year metal", { liveOnly: true });
  const tailrow = metal.groups.no.find((carrier) => carrier.name === "Tailrow");
  assert.match(tailrow.reasons[0].from, /October 1, 2026, page 1/);
  assert.match(tailrow.reasons[0].sentence, /40 years old/);
  const edison = metal.groups.no.find((carrier) => carrier.name === "Edison");
  assert.match(edison.reasons[0].from, /October 22, 2025, page 12/);
  assert.match(edison.reasons[0].sentence, /30 years old/);
  assert.equal(metal.groups.yes.some((carrier) => carrier.name === "Florida Peninsula"), false);
  assert.equal(metal.groups.maybe.some((carrier) => carrier.name === "Florida Peninsula"), true);
  const both = await answerQuestion("who will take a 16 year old shingle roof with a 16 year old water heater?", { liveOnly: true });
  assert.equal(both.groups.yes.length, 0);
  const citizens = both.groups.maybe.find((carrier) => carrier.name === "Citizens");
  assert.match(citizens.reasons.map((row) => `${row.sentence} ${row.from}`).join(" "), /March 4, 2024, page 24/);
  assert.match(citizens.reasons.map((row) => row.sentence).join(" "), /water heater/);
  const hint = await answerQuestion("who takes a 16 year old roof", { liveOnly: true });
  assert.match(hint.banner.join(" "), /Tip: add the roof type/);
});

test.after(async () => {
  await closeDb();
});
