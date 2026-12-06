import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { NextResponse } from "next/server";
import { clearSessionCookie, getSession, setSessionCookie } from "@/lib/auth";
import { rateLimit, rateLimitKey } from "@/lib/rateLimit";

// Compared against when the email doesn't exist, so a wrong email takes as
// long as a wrong password and response times don't reveal which accounts exist.
const DUMMY_HASH = bcrypt.hashSync("kop-dummy-password", 10);

// POST /api/auth — login
export async function POST(request: Request) {
  const limited = rateLimit(request, "login", 20, 15 * 60 * 1000);
  if (limited) return limited;

  const { email, password } = await request.json().catch(() => ({}));
  if (typeof email !== "string" || typeof password !== "string" || email.length > 254 || password.length > 128) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }
  const normalizedEmail = email.toLowerCase().trim();

  // Per-account limit: caps password guessing even from many IPs (~2.900 a day,
  // hopeless against a strong password) while staying high enough that a
  // stranger can't easily lock the real owner out.
  const accountLimited = rateLimitKey("login", normalizedEmail, 30, 15 * 60 * 1000);
  if (accountLimited) return accountLimited;

  const user = await db.user.findUnique({ where: { email: normalizedEmail } });

  // Only bcrypt hashes are accepted; plaintext passwords are never compared.
  const hash = user?.passwordHash.startsWith("$2") ? user.passwordHash : DUMMY_HASH;
  const isValid = (await bcrypt.compare(password, hash)) && !!user && hash !== DUMMY_HASH;

  if (!user || !isValid) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const sessionUser = { id: user.id, name: user.name, email: user.email, role: user.role };
  const response = NextResponse.json({ user: sessionUser });
  setSessionCookie(response, { ...sessionUser, sessionVersion: user.sessionVersion });
  return response;
}

// GET /api/auth — current session
export async function GET() {
  const session = await getSession();
  return NextResponse.json({ user: session }, { headers: { "Cache-Control": "private, no-store" } });
}

// DELETE /api/auth — logout
export async function DELETE() {
  const response = NextResponse.json({ success: true });
  clearSessionCookie(response);
  return response;
}
