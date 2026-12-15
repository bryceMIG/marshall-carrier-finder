import { NextResponse } from "next/server";
import { safeReturn } from "./lib/gate.mjs";

export async function middleware(request) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-return-path", safeReturn(request.nextUrl.pathname + request.nextUrl.search));
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("cache-control", "private, no-store");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("referrer-policy", "same-origin");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
