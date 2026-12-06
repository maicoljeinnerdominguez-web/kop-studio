import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Runs before every page and API request.
//
// 1. Pages get a Content-Security-Policy with a fresh nonce per request:
//    only scripts Next.js itself rendered (which carry the nonce) can run, so
//    injected <script> tags or inline handlers are blocked even if some
//    content ever slipped through unescaped. Inline *styles* stay allowed
//    because animations set style attributes, and they can't run code.
// 2. API calls that change data (POST/PUT/PATCH/DELETE) must come from this
//    site. Browsers always send an Origin header on those requests, so a page
//    on another domain can't make a logged-in admin's browser act for it.
//    The Wompi webhook is exempt: it is server-to-server and verified by
//    signature.

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const CROSS_SITE_ALLOWED = new Set(["/api/payments/wompi/webhook"]);

function allowedHosts(request: NextRequest): Set<string> {
  const hosts = new Set<string>([request.nextUrl.host]);
  const host = request.headers.get("host");
  if (host) hosts.add(host);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0].trim();
  if (forwardedHost) hosts.add(forwardedHost);
  if (process.env.SITE_URL) {
    try {
      hosts.add(new URL(process.env.SITE_URL).host);
    } catch {
      // ignore malformed SITE_URL
    }
  }
  return hosts;
}

function isCrossSite(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return !allowedHosts(request).has(new URL(origin).host);
    } catch {
      return true; // "null" or malformed origin
    }
  }
  // No Origin header: not a browser cross-site request, unless Fetch Metadata says so
  return request.headers.get("sec-fetch-site") === "cross-site";
}

function contentSecurityPolicy(nonce: string): string {
  const isDev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws:" : ""}`,
    "frame-ancestors 'none'",
    "form-action 'self' https://checkout.wompi.co",
    "base-uri 'self'",
    "object-src 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    if (!SAFE_METHODS.has(request.method) && !CROSS_SITE_ALLOWED.has(pathname) && isCrossSite(request)) {
      return NextResponse.json({ error: "Origen no permitido" }, { status: 403 });
    }
    return NextResponse.next();
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and image files served from /public
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|webmanifest|txt|xml)$).*)",
  ],
};
