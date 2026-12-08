import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { creditNotePdf, invoicePdf, pdfResponse, receiptPdf } from "@/lib/invoicing/pdf";
import { loadInvoice } from "@/lib/invoicing/service";

export const dynamic = "force-dynamic";

// The invoice, one of its receipts (?receipt=ID) or one of its credit notes (?credit=ID) as a PDF, for staff who may see that client.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  const { id } = await params;
  const inv = await loadInvoice(db, ctx, id);
  if (!inv) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const pdf = q.get("receipt") ? await receiptPdf(inv, q.get("receipt")!) : q.get("credit") ? await creditNotePdf(inv, q.get("credit")!) : await invoicePdf(inv);
  return pdf ? pdfResponse(pdf) : new Response("Not found", { status: 404 });
}
