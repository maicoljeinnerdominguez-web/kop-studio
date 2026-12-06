import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { NextResponse } from "next/server";
import { getSession, setSessionCookie } from "@/lib/auth";
import { rateLimit, rateLimitKey } from "@/lib/rateLimit";

// PUT /api/auth/password — change the logged-in user's password.
// Also signs out every other device: sessionVersion is bumped, so cookies
// issued before the change stop working, and this browser gets a new one.
export async function PUT(request: Request) {
  const limited = rateLimit(request, "password", 10, 15 * 60 * 1000);
  if (limited) return limited;

  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const accountLimited = rateLimitKey("password", session.id, 5, 15 * 60 * 1000);
  if (accountLimited) return accountLimited;

  const { currentPassword, newPassword } = await request.json().catch(() => ({}));
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return NextResponse.json(
      { error: "La nueva contraseña debe tener entre 8 y 128 caracteres" },
      { status: 400 }
    );
  }

  const user = await db.user.findUnique({ where: { id: session.id } });
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return NextResponse.json({ error: "La contraseña actual no es correcta" }, { status: 400 });
  }

  const updated = await db.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await bcrypt.hash(newPassword, 10),
      sessionVersion: { increment: 1 },
    },
  });

  const response = NextResponse.json({ success: true });
  setSessionCookie(response, {
    id: updated.id,
    email: updated.email,
    name: updated.name,
    role: updated.role,
    sessionVersion: updated.sessionVersion,
  });
  return response;
}
