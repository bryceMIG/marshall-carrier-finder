import { NextResponse } from "next/server";
import { getIdentity } from "../cursor/identity.js";
import { gateDecision, safeReturn, staffResponse } from "./lib/gate.mjs";

export async function middleware(request) {
  const identity = await getIdentity(request);
  const gate = gateDecision(identity);
  // A verified person whose email is not on the list is turned away here.
  // A missing or unverified token is not. The node server reads the same
  // x-cursor-identity headers and decides again, so an edge miss cannot
  // lock out a signed-in work email.
  if (!gate.ok && gate.reason === "allow") return staffResponse(gate, request);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-return-path", safeReturn(request.nextUrl.pathname + request.nextUrl.search));
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("cache-control", "private, no-store");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("referrer-policy", "same-origin");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|__cursor).*)"],
};
