import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { rateLimit } from "@/lib/rateLimit";

export async function POST(request: Request) {
  const limited = rateLimit(request, "register", 5, 60 * 60 * 1000);
  if (limited) return limited;

  try {
    const body = await request.json();
    const { name, email, password, phone, acceptPrivacy } = body;

    // Validation
    if (!name || typeof name !== "string" || name.trim().length < 2 || name.trim().length > 80) {
      return NextResponse.json(
        { error: "El nombre debe tener entre 2 y 80 caracteres" },
        { status: 400 }
      );
    }

    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
      return NextResponse.json(
        { error: "Ingresa un correo electrónico válido" },
        { status: 400 }
      );
    }

    if (!password || typeof password !== "string" || password.length < 8 || password.length > 128) {
      return NextResponse.json(
        { error: "La contraseña debe tener entre 8 y 128 caracteres" },
        { status: 400 }
      );
    }

    if (acceptPrivacy !== true) {
      return NextResponse.json(
        { error: "Debes autorizar el tratamiento de tus datos personales" },
        { status: 400 }
      );
    }

    // Check if user already exists
    const existingUser = await db.user.findUnique({ where: { email: normalizedEmail } });

    if (existingUser) {
      return NextResponse.json(
        { error: "Ya existe una cuenta con este correo electrónico" },
        { status: 409 }
      );
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);

    // Create user
    const user = await db.user.create({
      data: {
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        phone: typeof phone === "string" && phone.trim() ? phone.trim().slice(0, 30) : null,
        role: "USER",
        privacyAcceptedAt: new Date(),
      },
    });

    const sessionUser = { id: user.id, name: user.name, email: user.email, role: user.role };
    const response = NextResponse.json(
      { user: sessionUser, message: "¡Cuenta creada exitosamente!" },
      { status: 201 }
    );
    setSessionCookie(response, { ...sessionUser, sessionVersion: user.sessionVersion });
    return response;
  } catch (err) {
    console.error("Registration error:", err);
    return NextResponse.json(
      { error: "Error al crear la cuenta. Intenta de nuevo." },
      { status: 500 }
    );
  }
}