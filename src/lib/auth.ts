import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Server-side session: an HMAC-signed, httpOnly cookie. The client-side
// `isAdmin` flag in useAuthStore is only for UI; every protected API route
// must call requireAdmin()/getSession() instead of trusting the browser.
//
// The cookie only proves *who* the user is. Role and name are re-read from the
// database on every request, and the cookie carries the user's sessionVersion:
// changing the password bumps it, which invalidates every cookie issued before
// (e.g. one stolen from another device).

export const SESSION_COOKIE = "kop_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

/** What a new session cookie is issued for (sessionVersion comes from the DB row). */
export interface SessionSubject extends SessionUser {
  sessionVersion: number;
}

interface SessionPayload {
  id: string;
  v: number;
  exp: number;
}

let ephemeralSecret: string | null = null;

function getSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (secret && secret.length >= 16) return secret;
  // No secret configured: fall back to a per-process random secret so sessions
  // are still unforgeable (they just stop working after a restart).
  if (!ephemeralSecret) {
    console.warn(
      "[auth] AUTH_SECRET/NEXTAUTH_SECRET no está configurado (mín. 16 caracteres). " +
        "Las sesiones se invalidarán en cada reinicio."
    );
    ephemeralSecret = crypto.randomBytes(32).toString("hex");
  }
  return ephemeralSecret;
}

function sign(data: string): string {
  return crypto.createHmac("sha256", getSecret()).update(data).digest("base64url");
}

function createSessionToken(user: SessionSubject): string {
  const payload: SessionPayload = {
    id: user.id,
    v: user.sessionVersion,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE,
  };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${sign(data)}`;
}

/** Checks the signature and expiry only; getSession() also checks the DB. */
function readSessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const [data, signature] = token.split(".");
  if (!data || !signature) return null;

  const expected = Buffer.from(sign(data));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString()) as SessionPayload;
    if (typeof payload.id !== "string" || typeof payload.v !== "number") return null;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function setSessionCookie(response: NextResponse, user: SessionSubject) {
  response.cookies.set(SESSION_COOKIE, createSessionToken(user), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  const payload = readSessionToken(store.get(SESSION_COOKIE)?.value);
  if (!payload) return null;

  // Deleted users, demoted admins and revoked sessions lose access immediately
  const user = await db.user.findUnique({
    where: { id: payload.id },
    select: { id: true, email: true, name: true, role: true, sessionVersion: true },
  });
  if (!user || user.sessionVersion !== payload.v) return null;
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

/**
 * Returns a 401/403 response when the caller is not an admin, or null when the
 * request may proceed. Usage: `const denied = await requireAdmin(); if (denied) return denied;`
 */
export async function requireAdmin(): Promise<NextResponse | null> {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }
  return null;
}
