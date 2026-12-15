import { NextResponse } from "next/server";
import { getIdentity } from "../cursor/identity.js";
import { gateDecision, staffResponse } from "./lib/gate.mjs";

export async function middleware(request) {
  const identity = await getIdentity(request);
  const gate = gateDecision(identity);
  if (!gate.ok) return staffResponse();
  const response = NextResponse.next();
  response.headers.set("cache-control", "private, no-store");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("referrer-policy", "same-origin");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
