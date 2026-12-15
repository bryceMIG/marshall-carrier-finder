import { STRINGS } from "./copy.mjs";

export const ADMINS = new Set([
  "bryce@marshallig.com",
  "jay@marshallig.com",
  "sm@marshallig.com",
]);

export function isAdminEmail(email) {
  return ADMINS.has(String(email || "").trim().toLowerCase());
}

export function isOfficeEmail(email) {
  return /^[^@\s]+@marshallig\.com$/.test(String(email || "").trim().toLowerCase());
}

/** Google account gate. email_verified must be boolean true, and hd must be the Workspace domain. */
export function officeAccount(claims) {
  if (!claims || claims.email_verified !== true) return { ok: false, reason: "unverified" };
  if (String(claims.hd || "").trim().toLowerCase() !== "marshallig.com") return { ok: false, reason: "domain" };
  const email = String(claims.email || "").trim().toLowerCase();
  if (!isOfficeEmail(email)) return { ok: false, reason: "domain" };
  return {
    ok: true,
    viewer: {
      email,
      role: isAdminEmail(email) ? "admin" : "agent",
      name: String(claims.name || "Agent").replace(/[<>]/g, "").slice(0, 80) || "Agent",
      sub: String(claims.sub || "").slice(0, 120),
      stage: "production",
      simulated: false,
    },
  };
}

export function safeReturn(path) {
  const value = String(path || "/");
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\r\n]/.test(value)) return "/";
  return value;
}

export function nextPath(returnTo) {
  const url = new URL(safeReturn(returnTo), "https://app.local");
  url.searchParams.delete("error");
  const query = url.searchParams.toString();
  return url.pathname + (query ? `?${query}` : "");
}

export function signInHref(returnTo) {
  return "/api/auth/google?next=" + encodeURIComponent(nextPath(returnTo));
}

export function loginError(returnTo) {
  try {
    const code = new URL(safeReturn(returnTo), "https://app.local").searchParams.get("error") || "";
    if (code === "domain" || code === "unverified" || code === "setup" || code === "retry") return code;
  } catch {
    return "";
  }
  return "";
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function staffHtml(gate, returnTo = "/", ready = true) {
  const back = safeReturn(returnTo);
  const error = gate?.reason === "domain" || gate?.reason === "unverified" || gate?.reason === "setup" || gate?.reason === "retry"
    ? gate.reason
    : loginError(back);
  const note = error === "domain"
    ? STRINGS.staffDenied
    : error === "unverified"
      ? STRINGS.staffUnverified
      : error === "setup" || !ready
        ? STRINGS.staffSetup
        : error === "retry"
          ? STRINGS.staffRetry
          : "";
  const action = ready && error !== "setup"
    ? `<p><a class="big" href="${escapeHtml(signInHref(back))}">${STRINGS.staffSignIn}</a></p>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${STRINGS.staffTitle}</title>
<style>
  body { margin: 0; font-family: Georgia, "Iowan Old Style", serif; background: #eef3f8; color: #1b2836; }
  main { max-width: 34rem; margin: 12vh auto; background: #fff; border-top: 8px solid #073763; padding: 2rem 1.5rem; }
  h1 { color: #073763; font-size: 2rem; margin: 0 0 0.75rem; }
  p { font-size: 1.2rem; line-height: 1.45; margin: 0.4rem 0; }
  a.big, button { display: inline-block; min-height: 56px; margin-top: 1rem; background: #073763; color: #fff; border: 0; border-radius: 8px; padding: 0.8rem 1rem; font: inherit; font-weight: 700; text-decoration: none; cursor: pointer; }
</style>
</head>
<body>
<main>
  <h1>${STRINGS.staffTitle}</h1>
  <p>${STRINGS.staffBody}</p>
  ${note ? `<p>${note}</p>` : ""}
  ${action}
</main>
</body>
</html>`;
}

export function staffResponse(gate, request, ready = true) {
  const decision = gate && gate.ok === false ? gate : { ok: false, reason: "signed_out" };
  let returnTo = "/";
  try {
    if (request?.url) {
      const url = new URL(request.url);
      returnTo = url.pathname + url.search;
    } else if (request?.nextUrl) {
      returnTo = request.nextUrl.pathname + request.nextUrl.search;
    }
  } catch {
    returnTo = "/";
  }
  return new Response(staffHtml(decision, returnTo, ready), {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}
