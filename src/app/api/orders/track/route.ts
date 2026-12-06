import { db } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { rewriteOrderImagesList } from '@/lib/rewriteImages';
import { rateLimit } from '@/lib/rateLimit';

// GET /api/orders/track?email=...&ref=KOP-...
// Public order lookup. It needs BOTH the email used at checkout and the order
// reference shown on the confirmation page: an email alone would let anyone
// read a stranger's purchase history. Works for guest orders too.
export async function GET(request: NextRequest) {
  const limited = rateLimit(request, 'track', 20, 10 * 60 * 1000);
  if (limited) return limited;

  try {
    const { searchParams } = new URL(request.url);
    const email = searchParams.get('email')?.trim().toLowerCase();
    const reference = searchParams.get('ref')?.trim().toUpperCase();

    if (!email || !reference || email.length > 254 || reference.length > 64) {
      return NextResponse.json(
        { error: 'Email y número de pedido son requeridos' },
        { status: 400 }
      );
    }

    // Never expose the address or contact data on this public endpoint
    const orders = await db.order.findMany({
      where: { reference, customerEmail: email },
      omit: { shippingAddress: true, customerEmail: true, userId: true, wompiTransactionId: true },
      include: {
        items: {
          include: {
            productVariant: {
              include: {
                product: {
                  include: {
                    category: true,
                    images: {
                      where: { isPrimary: true },
                      take: 1,
                    },
                  },
                },
              },
            },
          },
        },
      },
      take: 1,
    });

    return NextResponse.json(
      { orders: rewriteOrderImagesList(orders as unknown as Record<string, unknown>[]) as typeof orders },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch {
    return NextResponse.json(
      { error: 'Error al buscar pedidos' },
      { status: 500 }
    );
  }
}
