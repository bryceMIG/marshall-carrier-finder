/** When a question is recorded. A GET link never records. Only a same-origin POST does. */

const BOX_KEYS = [
  "line",
  "county",
  "yearBuilt",
  "roofType",
  "roofAge",
  "coverageA",
  "occupancy",
  "construction",
  "claims",
  "coastFeet",
  "pool",
  "trampoline",
  "dog",
  "facts",
];

export function isRoofProduct(text) {
  return /\btesla\b|\btelsa\b|\bsolar roofs?\b|\bsolar shingles?\b|\bsolar tiles?\b/i.test(text);
}

export function hasBox(fields) {
  return BOX_KEYS.some((key) => String(fields?.[key] ?? "").trim());
}

export function shouldRecordQuestion(back, question, fields) {
  const q = String(question || "").trim();
  if (!q) return false;
  if (back === "/ask") return true;
  return !hasBox(fields) || isRoofProduct(q);
}
