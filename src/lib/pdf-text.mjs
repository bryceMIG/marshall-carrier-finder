import { extractText } from "unpdf";

export async function pagesFromPdf(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const result = await extractText(data, { mergePages: false });
  const parts = Array.isArray(result.text) ? result.text : [String(result.text || "")];
  return parts.map((text, index) => ({
    page: index + 1,
    text: String(text || "").replace(/\u0000/g, "").trim(),
  }));
}
