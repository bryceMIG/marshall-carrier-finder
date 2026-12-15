/** Flesch-Kincaid grade level. Lower means easier to read. */

export function syllables(word) {
  const raw = String(word).toLowerCase().replace(/[^a-z]/g, "");
  if (!raw) return 0;
  if (raw.length <= 3) return 1;
  let w = raw.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  if (!w) w = raw;
  const groups = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function fleschKincaid(text) {
  const clean = String(text || "")
    .replace(/\$[\d,]+/g, " dollars ")
    .replace(/\b\d[\d,]*\b/g, " number ")
    .replace(/[@#]/g, " ");
  const sentences = clean
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => /[a-zA-Z]/.test(s));
  const words = clean.split(/\s+/).filter((w) => /[a-zA-Z]/.test(w));
  if (!sentences.length || words.length < 3) return null;
  const syl = words.reduce((n, w) => n + syllables(w), 0);
  return 0.39 * (words.length / sentences.length) + 11.8 * (syl / words.length) - 15.59;
}

export function gradeBlock(parts) {
  const text = parts.filter(Boolean).join(" ");
  return fleschKincaid(text);
}
