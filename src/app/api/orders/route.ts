import { db } from "@/lib/db";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { createOrder, orderErrorResponse } from "@/lib/orders";
import { rateLimit } from "@/lib/rateLimit";
import { isWompiEnabled } from "@/lib/wompi";

// GET /api/orders — admins see all orders; customers only see the orders
// placed while logged into their account. Orders are NOT matched by email:
// emails aren't verified at signup, so anyone could register someone else's
// address and read their guest orders (with the shipping address).
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const where = session.role === "ADMIN" ? {} : { userId: session.id };

  const orders = await db.order.findMany({
    where,
    include: {
      items: {
        include: {
          productVariant: {
            include: { product: true },
          },
        },
      },
      user: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return NextResponse.json(orders, { headers: { "Cache-Control": "private, no-store" } });
}

// POST /api/orders — order reserved for manual payment (transfer/WhatsApp).
// Only offered while online payment is not configured; with Wompi on, orders
// must go through /api/payments/wompi/checkout so unpaid ones expire.
export async function POST(request: Request) {
  if (isWompiEnabled()) {
    return NextResponse.json(
      { error: "Completa tu compra con el pago en línea" },
      { status: 409 }
    );
  }

  const limited = rateLimit(request, "orders", 10, 10 * 60 * 1000);
  if (limited) return limited;

  try {
    const body = await request.json();
    const session = await getSession();

    const order = await createOrder({
      items: body.items,
      shippingAddress: body.shippingAddress,
      customerEmail: body.customerEmail,
      promoCode: body.promoCode,
      upsell: body.upsell,
      acceptPrivacy: body.acceptPrivacy,
      userId: session?.id ?? null,
    });

    return NextResponse.json(order, { status: 201 });
  } catch (error) {
    const { message, status } = orderErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
