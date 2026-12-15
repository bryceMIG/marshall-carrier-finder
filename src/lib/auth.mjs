import { headers } from "next/headers";
import { getIdentity } from "../../cursor/identity.js";
import { gateDecision } from "./gate.mjs";

export { safeBack, writeAllowed } from "./same-origin.mjs";

export async function currentGate() {
  // Pass the header bag as request.headers. next/headers() also has a .headers
  // field, and the identity helper would read that field instead of .get().
  const identity = await getIdentity({ headers: await headers() });
  return gateDecision(identity);
}

export async function currentViewer() {
  const gate = await currentGate();
  return gate.ok ? gate.viewer : null;
}

