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
import { parseFacts, mergeForm } from "../lib/facts.mjs";
import { carrierNames, runFind } from "../lib/engine.mjs";
import Results from "../components/Results.js";

export const dynamic = "force-dynamic";

export default async function FindPage({ searchParams }) {
  const viewer = await currentViewer();
  if (!viewer) return null;
  const sp = await searchParams;
  const facts = one(sp.facts);
  const line = one(sp.line);
  let result = null;
  if (line || facts) {
    const names = await carrierNames();
    const parsed = parseFacts(facts, names);
    const merged = mergeForm(parsed, sp);
    if (merged.input.line) result = await runFind(merged);
  }
  return (
    <>
      <form className="stack" method="get">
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
      </form>
      {!result ? <p className="note">{STRINGS.emptyFind}</p> : <Results groups={result.groups} banner={result.banner} />}
    </>
  );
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
