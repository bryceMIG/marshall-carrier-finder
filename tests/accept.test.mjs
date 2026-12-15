import assert from "node:assert/strict";
import test from "node:test";
import { STRINGS } from "../src/lib/copy.mjs";
import { closeDb, sql } from "../src/lib/db.mjs";
import { answerQuestion, clearEngineCache, listCarriers, runFind } from "../src/lib/engine.mjs";
import { mergeForm, parseFacts } from "../src/lib/facts.mjs";
import { looksLikeCredential } from "../src/lib/format.mjs";
import { saveFlag, updateRule } from "../src/lib/mutations.mjs";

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
  assert.equal(flood.groups.yes.some((c) => /citizens/i.test(c.name)), false);

  const min = await answerQuestion("Minimum Coverage A for Stand in Broward?");
  assert.match(min.text, /\$750,000/);
  assert.match(min.text, /Broward/);
  assert.match(min.text, /Stand/);
  assert.match(min.text, /Agency rule \(Bryce\)/);
  assert.doesNotMatch(min.text, /\$1,000,000/);

  const names = await listCarriers();
  const parsed = parseFacts("", names.map((c) => ({ name: c.name, aliases: c.aliases })));
  const merged = mergeForm(parsed, { line: "HO3", county: "Broward", coverageA: "600000" });
  const form = await runFind(merged);
  const stand = form.groups.no.find((c) => c.name === "Stand");
  assert.ok(stand, "Stand should be in the no group");
  const standText = stand.reasons.map((r) => r.sentence).join(" ");
  assert.match(standText, /\$750,000/);
  assert.match(standText, /\$600,000/);
  assert.match(standText, /Broward/);

  const vacant = await answerQuestion("Who writes a vacant DP3 in Volusia?");
  const vacantOk = vacant.fallback || /From:|guide does not say|vacant/i.test(vacant.text);
  assert.equal(vacantOk, true);
  assert.doesNotMatch(vacant.text, /citizens/i);

  const missing = await answerQuestion("Can anyone write a houseboat with a zipline?");
  assert.equal(missing.fallback, true);
  assert.equal(missing.text, STRINGS.fallback);

  const hidden = names.filter((c) => /citizens/i.test(c.name));
  assert.equal(hidden.length, 0);
  const blob = JSON.stringify({ bop, flood, min, form, vacant, missing });
  assert.doesNotMatch(blob, /citizens/i);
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
  assert.doesNotMatch(JSON.stringify(shingle), /citizens/i);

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

test.after(async () => {
  await closeDb();
});
