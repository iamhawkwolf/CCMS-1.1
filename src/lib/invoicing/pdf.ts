// Invoice, receipt and credit note PDFs (T22.4, T22.6, T22.7), drawn with the same engine as letters (T4): the consultancy's logo, name,
// address and brand colour, then the document. Nothing is stored: each PDF is drawn from the records when it is asked for.
import type { Consultancy } from "@prisma/client";
import { paymentLines } from "@/lib/account/validate";
import { parseBlocks } from "@/lib/docs/blocks";
import { renderPdf } from "@/lib/docs/pdf";
import { pdfFileName } from "@/lib/docs/rules";
import { loadImage } from "@/lib/docs/service";
import { getStore } from "@/lib/storage";
import { creditNoteText, invoiceText, receiptText, type Party } from "./documents";
import { balanceOf, upiUri } from "./rules";
import { settlementOf, type InvoiceFull } from "./service";

export interface Pdf { bytes: Uint8Array; fileName: string }

async function draw(c: Consultancy, title: string, text: string, ref: string, now: Date): Promise<Uint8Array> {
  const logo = await loadImage(getStore(), c.logoKey, c.logoType);
  const pdf = await renderPdf({
    title,
    blocks: parseBlocks(text),
    brand: { name: c.name, address: c.address, contact: [c.contactEmail, c.contactPhone].filter(Boolean).join(" · ") || null, color: c.brandColor },
    logo,
    signature: null,
    ref,
    createdAt: now,
  });
  return pdf.bytes;
}

const supplierOf = (c: Consultancy): Party => ({ name: c.name, address: c.address, gstin: c.gstin, pan: c.pan, state: c.state });
const clientOf = (i: InvoiceFull): Party => ({ name: i.client.name, address: i.client.address, gstin: i.client.gstin, state: i.client.state });

export async function invoicePdf(inv: InvoiceFull, now: Date = new Date()): Promise<Pdf> {
  const c = inv.consultancy;
  const s = settlementOf(inv);
  const owed = balanceOf(s);
  const text = invoiceText({
    number: inv.number,
    issueDate: inv.issueDate,
    dueDate: inv.dueDate,
    supplier: supplierOf(c),
    client: clientOf(inv),
    placeOfSupply: inv.placeOfSupply,
    lines: inv.lines.map((l) => ({ description: l.description, sac: l.sac, quantity: String(l.quantity), ratePaise: l.ratePaise, amountPaise: l.amountPaise })),
    totals: { subtotalPaise: inv.subtotalPaise, cgstPaise: inv.cgstPaise, sgstPaise: inv.sgstPaise, igstPaise: inv.igstPaise, totalPaise: inv.totalPaise },
    creditNotes: inv.creditNotes.map((n) => ({ number: n.number, totalPaise: n.totalPaise })),
    tdsPaise: inv.tdsPaise,
    paidPaise: s.paidPaise,
    balancePaise: owed,
    notes: inv.notes,
    payTo: paymentLines(c),
    upi: upiUri({ vpa: c.upiId, payee: c.name, amountPaise: owed, note: inv.number }),
    payLink: inv.paymentLinkUrl,
    cancelled: inv.status === "VOID" ? (inv.voidReason ?? "This invoice was cancelled") : null,
    draft: inv.status === "DRAFT",
  });
  return { bytes: await draw(c, inv.status === "DRAFT" ? "Draft invoice" : "Tax invoice", text, inv.number, now), fileName: pdfFileName("Invoice", inv.number.replace(/\//g, "-"), inv.client.name) };
}

export async function receiptPdf(inv: InvoiceFull, receiptId: string, now: Date = new Date()): Promise<Pdf | null> {
  const r = inv.receipts.find((x) => x.id === receiptId);
  const p = r && inv.payments.find((x) => x.id === r.paymentId);
  if (!r || !p) return null;
  const s = settlementOf(inv);
  // The balance as it stood right after this payment: later payments and credits are not counted.
  const paidThen = inv.payments.filter((x) => x.paidAt <= p.paidAt).reduce((a, x) => a + x.amountPaise, 0);
  const text = receiptText({
    number: r.number,
    issuedAt: r.issuedAt,
    supplier: supplierOf(inv.consultancy),
    client: clientOf(inv),
    invoiceNumber: inv.number,
    invoiceTotalPaise: inv.totalPaise,
    amountPaise: r.amountPaise,
    method: p.method,
    reference: p.reference,
    paidAt: p.paidAt,
    balanceAfterPaise: balanceOf({ ...s, paidPaise: paidThen }),
  });
  return { bytes: await draw(inv.consultancy, "Receipt", text, r.number, now), fileName: pdfFileName("Receipt", r.number.replace(/\//g, "-"), inv.client.name) };
}

export async function creditNotePdf(inv: InvoiceFull, creditId: string, now: Date = new Date()): Promise<Pdf | null> {
  const n = inv.creditNotes.find((x) => x.id === creditId);
  if (!n) return null;
  const text = creditNoteText({
    number: n.number,
    issuedAt: n.issueDate,
    supplier: supplierOf(inv.consultancy),
    client: clientOf(inv),
    invoiceNumber: inv.number,
    invoiceDate: inv.issueDate,
    reason: n.reason,
    totals: { subtotalPaise: n.subtotalPaise, cgstPaise: n.cgstPaise, sgstPaise: n.sgstPaise, igstPaise: n.igstPaise, totalPaise: n.totalPaise },
  });
  return { bytes: await draw(inv.consultancy, "Credit note", text, n.number, now), fileName: pdfFileName("Credit note", n.number.replace(/\//g, "-"), inv.client.name) };
}

/** The headers for sending a PDF to the browser. */
export const pdfResponse = (p: Pdf): Response =>
  new Response(Buffer.from(p.bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${p.fileName}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
