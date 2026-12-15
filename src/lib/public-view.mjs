import { STRINGS } from "./copy.mjs";
import { plainDate } from "./format.mjs";

export function shortCite(reason) {
  if (!reason) return "";
  const when = plainDate(reason.sourceDate || "");
  const page = reason.page ? `, page ${reason.page}` : "";
  if (reason.sourceKind === "agency_rule") return `From: Office rule${when ? `, ${when}` : ""}.`;
  const name = String(reason.sourceLabel || "the guide").replace(/\s+/g, " ").slice(0, 140);
  return `From: ${name}${when ? `, ${when}` : ""}${page}.`;
}

export function scrubPublicText(text) {
  return String(text || "")
    .replace(/Agency rule \(Bryce\)/g, "Office rule")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\bQuote:.*$/gim, "")
    .replace(/\bSubject:.*$/gim, "")
    .replace(/\bMessage [0-9a-f]{8,}\.?/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +\n/g, "\n")
    .trim();
}

function publicFrom(reason) {
  if (reason.sourceLabel || reason.sourceKind === "agency_rule" || reason.page) return shortCite(reason);
  return scrubPublicText(reason.from || "");
}

function mapCard(card) {
  return {
    ...card,
    email: "",
    docs: [],
    portal: "",
    reasons: (card.reasons || []).map((reason) => ({
      ...reason,
      url: "",
      sentence: scrubPublicText(reason.sentence),
      from: publicFrom(reason),
    })),
  };
}

export function forVisitor(answer) {
  if (!answer) return answer;
  const groups = answer.groups
    ? {
        yes: (answer.groups.yes || []).map(mapCard),
        maybe: (answer.groups.maybe || []).map(mapCard),
        no: (answer.groups.no || []).map(mapCard),
      }
    : answer.groups;
  let text = scrubPublicText(answer.text || "");
  if (answer.hits?.length) {
    const lines = [STRINGS.maybe];
    for (const hit of answer.hits.slice(0, 8)) {
      const when = plainDate(hit.date);
      lines.push(`${hit.carrier}.`);
      lines.push(`From: ${hit.title || "the guide"}${when ? `, ${when}` : ""}${hit.page ? `, page ${hit.page}` : ""}.`);
    }
    text = lines.join("\n");
  }
  return { ...answer, groups, text, hits: [] };
}
