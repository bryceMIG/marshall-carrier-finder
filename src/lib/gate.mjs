import { STRINGS } from "./copy.mjs";

export const ADMINS = new Set([
  "bryce@marshallig.com",
  "jay@marshallig.com",
  "sm@marshallig.com",
]);

/** Invented local preview. A published sign-in never sets simulated, so this email cannot get in there. */
const LOCAL_PREVIEW = "dev.viewer@marshallig.com";

export function isAllowedStaff(email) {
  return ADMINS.has(String(email || "").trim().toLowerCase());
}

export function gateDecision(identity) {
  if (!identity || !identity.verified || identity.kind === "key") {
    return { ok: false, reason: "signed_out" };
  }
  const email = String(identity.email || "").trim().toLowerCase();
  const localPreview = identity.simulated === true && email === LOCAL_PREVIEW;
  if (!isAllowedStaff(email) && !localPreview) {
    return { ok: false, reason: "allow", email };
  }
  return {
    ok: true,
    viewer: {
      email,
      role: "admin",
      name: identity.name || "Agent",
      sub: identity.sub || "",
      stage: identity.stage === "preview" ? "preview" : "production",
      simulated: identity.simulated === true,
    },
  };
}

export function safeReturn(path) {
  const value = String(path || "/");
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\r\n]/.test(value)) return "/";
  return value;
}

export function signInHref(returnTo) {
  return "/__cursor/sign-in?return_to=" + encodeURIComponent(safeReturn(returnTo));
}

export function switchAccountHref(returnTo) {
  return "/__cursor/switch-account?return_to=" + encodeURIComponent(safeReturn(returnTo));
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function staffHtml(gate, returnTo = "/") {
  const back = safeReturn(returnTo);
  const wrong = gate?.reason === "allow";
  const email = wrong ? escapeHtml(gate.email || "") : "";
  const account = wrong
    ? email
      ? `<p>${STRINGS.staffAs} <strong>${email}</strong>.</p><p>${STRINGS.staffDenied}</p>`
      : `<p>${STRINGS.staffNoEmail}</p>`
    : "";
  const action = wrong
    ? `<form method="post" action="${escapeHtml(switchAccountHref(back))}"><button type="submit">${STRINGS.staffSwitch}</button></form>`
    : `<p><a class="big" href="${escapeHtml(signInHref(back))}">${STRINGS.staffSignIn}</a></p>`;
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
  ${account}
  ${action}
</main>
</body>
</html>`;
}

export function staffResponse(gate, request) {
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
  return new Response(staffHtml(decision, returnTo), {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}
