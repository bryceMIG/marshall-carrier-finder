import {
  CONSTRUCTION_OPTIONS,
  COUNTIES,
  LINE_CHOICES,
  MORE_LINES,
  OCCUPANCY_OPTIONS,
  ROOF_OPTIONS,
  STRINGS,
} from "../lib/copy.mjs";
import { currentViewer } from "../lib/auth.mjs";
import { hasBox, isRoofProduct } from "../lib/ask-log.mjs";
import { parseFacts, mergeForm } from "../lib/facts.mjs";
import { answerQuestion, carrierNames, ownLogId, runFind } from "../lib/engine.mjs";
import Results from "../components/Results.js";

export const dynamic = "force-dynamic";

export default async function FindPage({ searchParams }) {
  const viewer = await currentViewer();
  if (!viewer) return null;
  const sp = await searchParams;
  const fields = fieldsFrom(sp);
  const facts = fields.facts;
  const question = fields.q.trim();
  const line = fields.line;
  const boxFacts = hasBox(fields);
  let groups = null;
  let banner = [];
  let plain = "";
  const logId = await ownLogId(viewer, one(sp.log));
  if (question && (!boxFacts || isRoofProduct(question))) {
    const answer = await answerQuestion(question);
    banner = [...(answer.banner || [])];
    if (boxFacts) banner.push(STRINGS.questionWins);
    if (answer.fallback || answer.direct || !(answer.groups.yes.length + answer.groups.maybe.length + answer.groups.no.length)) {
      plain = answer.text;
    } else {
      groups = answer.groups;
    }
  } else if (question || boxFacts) {
    const names = await carrierNames();
    const parsed = parseFacts(question || facts, names);
    const merged = mergeForm(parsed, { ...sp, facts: question || facts });
    if (!merged.input.line) {
      merged.input.line = "HO3";
      merged.asked.line = true;
      banner.push(STRINGS.usedHome);
    }
    const result = await runFind(merged);
    groups = result.groups;
    banner = [...banner, ...(result.banner || [])];
  }
  return (
    <>
      <form className="stack" action="/api/question" method="post">
        <input type="hidden" name="back" value="/" />
        <h2 id="ask-heading">{STRINGS.quickAsk}</h2>
        <label>
          <span className="help">{STRINGS.quickHelp}</span>
          <textarea name="q" defaultValue={question} placeholder="who takes a tesla roof" aria-labelledby="ask-heading" />
        </label>
        <button type="submit">{STRINGS.findButton}</button>
        <details className="more" open={boxFacts ? true : undefined}>
          <summary>{STRINGS.moreBoxes}</summary>
          <p className="help">{STRINGS.boxesHelp}</p>
        <h2>{STRINGS.step1}</h2>
        <div className="choices">
          {LINE_CHOICES.map((item) => (
            <label className="choice" key={item.id}>
              <input type="radio" name="line" value={item.id} defaultChecked={line === item.id} />
              <span>{item.label}</span>
              <small>{item.help}</small>
            </label>
          ))}
        </div>
        <details>
          <summary>{STRINGS.moreTypes}</summary>
          <div className="choices">
            {MORE_LINES.map((item) => (
              <label className="choice" key={item.id}>
                <input type="radio" name="line" value={item.id} defaultChecked={line === item.id} />
                <span>{item.label}</span>
                <small>{item.help}</small>
              </label>
            ))}
          </div>
        </details>

        <h2>{STRINGS.step2}</h2>
        <p className="help">{STRINGS.blankHelp}</p>
        <label>
          {STRINGS.county}
          <select name="county" defaultValue={one(sp.county)}>
            <option value="">I do not know</option>
            {COUNTIES.map((county) => (
              <option key={county} value={county}>{county}</option>
            ))}
          </select>
        </label>
        <label>
          {STRINGS.yearBuilt}
          <input name="yearBuilt" inputMode="numeric" defaultValue={one(sp.yearBuilt)} />
        </label>
        <label>
          {STRINGS.roofType}
          <span className="help">{STRINGS.roofTypeHelp}</span>
          <select name="roofType" defaultValue={one(sp.roofType)}>
            {ROOF_OPTIONS.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </label>
        <label>
          {STRINGS.roofAge}
          <input name="roofAge" inputMode="numeric" defaultValue={one(sp.roofAge)} />
        </label>
        <label>
          {STRINGS.coverage}
          <span className="help">{STRINGS.coverageHelp}</span>
          <input name="coverageA" inputMode="numeric" defaultValue={one(sp.coverageA)} />
        </label>
        <label>
          {STRINGS.occupancy}
          <select name="occupancy" defaultValue={one(sp.occupancy)}>
            {OCCUPANCY_OPTIONS.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </label>
        <label>
          {STRINGS.construction}
          <select name="construction" defaultValue={one(sp.construction)}>
            {CONSTRUCTION_OPTIONS.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </label>
        <label>
          {STRINGS.claims}
          <input name="claims" inputMode="numeric" defaultValue={one(sp.claims)} />
        </label>
        <label>
          {STRINGS.coast}
          <span className="help">{STRINGS.coastHelp}</span>
          <input name="coastFeet" inputMode="numeric" defaultValue={one(sp.coastFeet)} />
        </label>
        <YesNo name="pool" label={STRINGS.pool} value={one(sp.pool)} />
        <YesNo name="trampoline" label={STRINGS.trampoline} value={one(sp.trampoline)} />
        <YesNo name="dog" label={STRINGS.dog} value={one(sp.dog)} />
        <label>
          {STRINGS.factsLabel}
          <span className="help">{STRINGS.factsExample}</span>
          <textarea name="facts" defaultValue={facts} />
        </label>
        <button type="submit">{STRINGS.findButton}</button>
        </details>
      </form>
      {!groups && !plain ? <p className="note">{STRINGS.emptyFind}</p> : null}
      {plain ? <p className="card">{plain}</p> : null}
      {groups ? <Results groups={groups} banner={banner} /> : null}
      {logId ? (
        <form action="/api/helpful" method="post" className="row">
          <input type="hidden" name="id" value={logId} />
          <button type="submit" name="helpful" value="yes">{STRINGS.helped}</button>
          <button type="submit" name="helpful" value="no">{STRINGS.notHelped}</button>
        </form>
      ) : null}
    </>
  );
}

function fieldsFrom(sp) {
  const keys = ["q", "facts", "line", "county", "yearBuilt", "roofType", "roofAge", "coverageA", "occupancy", "construction", "claims", "coastFeet", "pool", "trampoline", "dog"];
  const fields = {};
  for (const key of keys) fields[key] = one(sp[key]);
  return fields;
}

function YesNo({ name, label, value }) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value}>
        <option value="">I do not know</option>
        <option value="yes">{STRINGS.yesWord}</option>
        <option value="no">{STRINGS.noWord}</option>
      </select>
    </label>
  );
}

function one(value) {
  if (Array.isArray(value)) return String(value[0] ?? "");
  return value == null ? "" : String(value);
}
