import { headers } from "next/headers";
import { getIdentity } from "../../cursor/identity.js";
import { gateDecision } from "./gate.mjs";

export { safeBack, writeAllowed } from "./same-origin.mjs";

export async function currentViewer() {
  const identity = await getIdentity(await headers());
  const gate = gateDecision(identity);
  return gate.ok ? gate.viewer : null;
}

