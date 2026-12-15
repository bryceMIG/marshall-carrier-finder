import { STRINGS } from "../lib/copy.mjs";
import { safeHref } from "../lib/format.mjs";
import CopyButton from "./CopyButton.js";

export function summaryText(groups, banner = []) {
  const lines = [...banner];
  for (const [title, cards] of [
    [STRINGS.yes, groups.yes],
    [STRINGS.maybe, groups.maybe],
    [STRINGS.no, groups.no],
  ]) {
    lines.push(title);
    if (!cards.length) {
      lines.push("None.");
      continue;
    }
    for (const card of cards) {
      if (card.silent) continue;
      lines.push(card.name);
      for (const reason of card.reasons) lines.push(reason.sentence);
      const from = card.reasons.map((r) => r.from).find(Boolean);
      if (from) lines.push(from);
    }
    const silent = cards.filter((c) => c.silent).map((c) => c.name);
    if (silent.length) lines.push(`${STRINGS.guideSilent} ${silent.join(", ")}.`);
    const sheet = cards.filter((c) => c.sheetOnly).map((c) => c.name);
    if (sheet.length) lines.push(`${STRINGS.sheetOnly} ${sheet.join(", ")}.`);
  }
  return lines.filter(Boolean).join("\n");
}

export default function Results({ groups, banner = [], canFlag = false }) {
  return (
    <section className="results" id="results">
      <h2>{STRINGS.step3}</h2>
      {banner.map((line) => (
        <p className="note" key={line}>{line}</p>
      ))}
      <Bucket title={STRINGS.yes} tone="yes" mark="✓" cards={groups.yes} canFlag={canFlag} />
      <Bucket title={STRINGS.maybe} tone="maybe" mark="!" cards={groups.maybe} canFlag={canFlag} />
      <Bucket title={STRINGS.no} tone="no" mark="✕" cards={groups.no} canFlag={canFlag} />
      <CopyButton text={summaryText(groups, banner)} />
    </section>
  );
}

function Bucket({ title, tone, mark, cards, canFlag }) {
  const view = splitCards(cards);
  return (
    <section className={`bucket ${tone}`}>
      <h3><span className="mark" aria-hidden="true">{mark}</span> {title}</h3>
      {!cards.length ? <p>None.</p> : null}
      {view.singles.map((card) => (
        <Card key={card.id || card.name} card={card} canFlag={canFlag} />
      ))}
      {view.grouped.map((group) => (
        <article key={group.sentence} className="card">
          <p>{group.sentence}</p>
          <p>{group.names.join(", ")}.</p>
          <Cite card={group.sample} />
        </article>
      ))}
      {view.sheet.length ? (
        <p>{STRINGS.sheetOnly} {view.sheet.map((c) => c.name).join(", ")}.</p>
      ) : null}
      {view.silent.length ? (
        <p>{STRINGS.guideSilent} {view.silent.map((c) => c.name).join(", ")}.</p>
      ) : null}
    </section>
  );
}

function splitCards(cards) {
  const silent = cards.filter((c) => c.silent);
  const sheet = cards.filter((c) => c.sheetOnly);
  const rest = cards.filter((c) => !c.silent && !c.sheetOnly);
  const piles = new Map();
  const singles = [];
  for (const card of rest) {
    const soft = card.reasons.every((r) => r.effect === "unknown" || r.effect === "soft" || r.effect === "silent");
    const key = card.reasons.map((r) => r.sentence).join(" ");
    if (soft && key.length < 280) {
      const list = piles.get(key) || [];
      list.push(card);
      piles.set(key, list);
    } else singles.push(card);
  }
  const grouped = [];
  for (const [sentence, list] of piles) {
    if (list.length >= 3) grouped.push({ sentence, names: list.map((c) => c.name), sample: list[0] });
    else singles.push(...list);
  }
  return { silent, sheet, singles, grouped };
}

function Card({ card, canFlag }) {
  return (
    <article className="card">
      <h4>{card.name}</h4>
      <p className="conf">{card.confidenceWords}</p>
      {card.reasons.map((reason, index) => (
        <p key={`${index}-${reason.field}`}>{reason.sentence}</p>
      ))}
      <Cite card={card} />
      {card.verify ? <p>{STRINGS.conflictNote}</p> : null}
      {card.docs?.length ? <p>Send these papers: {card.docs.join(", ")}.</p> : null}
      {card.email ? <p>Send the file to {card.email}.</p> : null}
      {canFlag ? (
        <form action="/api/flag" method="post" className="flag">
          <input type="hidden" name="targetType" value="rule" />
          <input type="hidden" name="targetId" value={card.reasons.find((r) => r.ruleId)?.ruleId || String(card.id || card.name)} />
          <label>
            What looks wrong?
            <input name="note" required maxLength={500} />
          </label>
          <button type="submit">{STRINGS.flag}</button>
        </form>
      ) : null}
    </article>
  );
}

function Cite({ card }) {
  const reason = card.reasons?.find((r) => r.from) || card.reasons?.[0];
  if (!reason?.from) return null;
  const href = safeHref(reason.url);
  return (
    <p className="cite">
      {reason.from}{" "}
      {href ? <a href={href} target="_blank" rel="noreferrer">{STRINGS.openGuide}</a> : null}
    </p>
  );
}
