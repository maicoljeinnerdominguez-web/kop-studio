import { NextResponse } from "next/server";

// Simple in-memory fixed-window rate limiter (per process). Good enough for a
// single Railway instance; use Redis or similar if the app is scaled out.
const buckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Best-effort client IP. The first X-Forwarded-For entry is whatever the client
 * typed, so it is only used as a last resort: X-Real-IP (set by the platform's
 * proxy) wins, and CLIENT_IP_HEADER can name the exact header your host sets.
 * Because IPs can still be shared or spoofed, sensitive endpoints (login,
 * password change) are also limited per account with rateLimitKey().
 */
function clientIp(request: Request): string {
  const custom = process.env.CLIENT_IP_HEADER;
  if (custom) {
    const value = request.headers.get(custom)?.split(",")[0].trim();
    if (value) return value;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0].trim() || "unknown";
}

function hit(key: string, limit: number, windowMs: number): NextResponse | null {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size > 10000) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }

  bucket.count++;
  if (bucket.count > limit) {
    const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
    return NextResponse.json(
      { error: "Demasiados intentos. Intenta de nuevo más tarde." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }
  return null;
}

/** Limits requests per client IP. */
export function rateLimit(
  request: Request,
  name: string,
  limit: number,
  windowMs: number
): NextResponse | null {
  return hit(`${name}:ip:${clientIp(request)}`, limit, windowMs);
}

/** Limits requests per arbitrary key (e.g. the account being logged into). */
export function rateLimitKey(
  name: string,
  key: string,
  limit: number,
  windowMs: number
): NextResponse | null {
  return hit(`${name}:key:${key}`, limit, windowMs);
}
