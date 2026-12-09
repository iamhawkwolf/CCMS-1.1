import { publicLinkGate } from "@/lib/auth/limits";
import { db } from "@/lib/db";
import { consultancyPaused, pausedResponse } from "@/lib/owner/paused";
import { creditNotePdf, invoicePdf, pdfResponse, receiptPdf } from "@/lib/invoicing/pdf";
import { loadByToken } from "@/lib/invoicing/public";

export const dynamic = "force-dynamic";

// What a client opens from the link in an email: the invoice, a receipt (?receipt=ID) or a credit note (?credit=ID). A draft is never shown.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const limited = await publicLinkGate();
  if (limited) return limited;
  const inv = await loadByToken(db, token);
  if (!inv) return new Response("Not found", { status: 404 });
  if (await consultancyPaused(inv.consultancyId)) return pausedResponse();
  const q = new URL(req.url).searchParams;
  const pdf = q.get("receipt") ? await receiptPdf(inv, q.get("receipt")!) : q.get("credit") ? await creditNotePdf(inv, q.get("credit")!) : await invoicePdf(inv);
  return pdf ? pdfResponse(pdf) : new Response("Not found", { status: 404 });
}
