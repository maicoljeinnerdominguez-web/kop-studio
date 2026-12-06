import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

// Spreadsheet apps run cells starting with = + - @ as formulas; a subscriber
// could sign up as "=HYPERLINK(...)@x.co". Quote every cell and neutralize those.
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

// GET /api/admin/newsletter — CSV of subscribers with consent dates
export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;

  const subscribers = await db.newsletterSubscriber.findMany({ orderBy: { createdAt: "desc" } });
  const csv = [
    "email,autorizado_el",
    ...subscribers.map((s) => `${csvCell(s.email)},${csvCell(s.consentAt.toISOString())}`),
  ].join("\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="suscriptores-newsletter.csv"',
      "Cache-Control": "private, no-store",
    },
  });
}
