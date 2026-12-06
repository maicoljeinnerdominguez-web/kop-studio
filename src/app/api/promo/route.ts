import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/rateLimit';

// POST /api/promo — preview a code's discount in the cart. Rate limited so
// codes can't be discovered by trying many combinations.
export async function POST(request: NextRequest) {
  const limited = rateLimit(request, 'promo', 20, 10 * 60 * 1000);
  if (limited) return limited;

  try {
    const body = await request.json();
    const { code, subtotal } = body as { code?: string; subtotal?: number };

    if (!code || typeof code !== 'string' || code.length > 40 || typeof subtotal !== 'number' || subtotal <= 0) {
      return NextResponse.json(
        { valid: false, error: 'Código y monto requeridos' },
        { status: 400 }
      );
    }

    const promo = await db.promoCode.findUnique({
      where: { code: code.toUpperCase().trim() },
    });

    if (!promo || !promo.isActive) {
      return NextResponse.json(
        { valid: false, error: 'Código no encontrado' },
        { status: 200 }
      );
    }

    if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) {
      return NextResponse.json(
        { valid: false, error: 'Este código ha expirado' },
        { status: 200 }
      );
    }

    if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) {
      return NextResponse.json(
        { valid: false, error: 'Este código ya no está disponible' },
        { status: 200 }
      );
    }

    if (promo.minPurchase !== null && subtotal < promo.minPurchase) {
      return NextResponse.json(
        {
          valid: false,
          error: `El monto mínimo de compra es $${Math.round(promo.minPurchase).toLocaleString('es-CO')}`,
        },
        { status: 200 }
      );
    }

    // Same clamping as the server-side order total (src/lib/orders.ts)
    const discountAmount =
      promo.type === 'PERCENTAGE'
        ? Math.round((subtotal * Math.min(promo.value, 100)) / 100)
        : Math.min(promo.value, subtotal);

    return NextResponse.json({
      valid: true,
      code: promo.code,
      type: promo.type,
      value: promo.value,
      discountAmount,
    });
  } catch {
    return NextResponse.json(
      { valid: false, error: 'Error al validar el código' },
      { status: 500 }
    );
  }
}