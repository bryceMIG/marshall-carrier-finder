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
  if (!identity || !identity.verified) {
    return { ok: false, reason: "no_email" };
  }
  if (identity.kind === "key") {
    return { ok: false, reason: "no_email" };
  }
  const email = String(identity.email || "").trim().toLowerCase();
  const localPreview = identity.simulated === true && email === LOCAL_PREVIEW;
  if (!isAllowedStaff(email) && !localPreview) {
    return { ok: false, reason: "allow" };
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

export function staffHtml() {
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
</style>
</head>
<body>
<main>
  <h1>${STRINGS.staffTitle}</h1>
  <p>${STRINGS.staffBody}</p>
</main>
</body>
</html>`;
}

export function staffResponse() {
  return new Response(staffHtml(), {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}
