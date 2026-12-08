// What the client's own page (/inv/<token>) may read. The token is a long random secret; a draft is never shown through it.
import type { PrismaClient } from "@prisma/client";
import { feature } from "./gate";
import type { InvoiceFull } from "./service";

const include = {
  client: true,
  lines: { orderBy: { id: "asc" as const } },
  payments: { orderBy: { paidAt: "asc" as const }, include: { receipt: true } },
  receipts: { orderBy: { issuedAt: "asc" as const } },
  creditNotes: { orderBy: { issueDate: "asc" as const } },
  consultancy: true,
};

export async function loadByToken(db: PrismaClient, token: string): Promise<InvoiceFull | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const inv = await db.invoice.findUnique({ where: { shareToken: token }, include });
  if (!inv || inv.status === "DRAFT") return null;
  if (!(await feature(inv.consultancyId, inv.consultancy.plan, inv.clientId))) return null;
  return inv;
}
