/** Writes use the same signed-in allow-list as reads, plus this site check. Same-origin or none only. A missing Sec-Fetch-Site header is refused. Origin is never compared to Host. */
export function writeAllowed(request) {
  const site = request.headers.get("sec-fetch-site");
  return site === "same-origin" || site === "none";
}

export function safeBack(request) {
  const ref = request.headers.get("referer") || "";
  const origin = request.headers.get("origin") || "";
  if (!origin || origin === "null") return "/";
  try {
    const url = new URL(ref);
    if (url.origin !== origin) return "/";
    const path = url.pathname + url.search;
    if (path.startsWith("/") && !path.startsWith("//")) return path;
  } catch {
    return "/";
  }
  return "/";
}
