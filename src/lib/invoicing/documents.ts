// The text of an invoice, a receipt and a credit note, written in the small markup the PDF engine (T4) draws. Pure.
import { formatRupees } from "@/lib/billing/gst";
import { inrInWords } from "@/lib/docs/format";
import { formatDate } from "@/lib/time";

/** Stops a name or an address from being read as markup (a leading "-" or "1.", a "|" in a table cell, **bold**). */
export const esc = (s: string): string => s.replace(/\s*\n\s*/g, " ").trim().replace(/([\\*|[\]])/g, "\\$1").replace(/^([#>+-])/, "\\$1").replace(/^(\d{1,3})([.)])/, "$1\\$2");

export interface Party { name: string; address: string | null; gstin: string | null; pan?: string | null; state?: string | null }

export interface DocLine { description: string; sac: string; quantity: string; ratePaise: number; amountPaise: number }
export interface Totals { subtotalPaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number }

const taxRows = (t: Totals): string[] => [
  `>> Subtotal: ${formatRupees(t.subtotalPaise)}`,
  ...(t.igstPaise > 0 ? [`>> IGST 18%: ${formatRupees(t.igstPaise)}`] : [`>> CGST 9%: ${formatRupees(t.cgstPaise)}`, `>> SGST 9%: ${formatRupees(t.sgstPaise)}`]),
];
const words = (paise: number): string => inrInWords((paise / 100).toFixed(2));
const party = (p: Party): string => [`**${esc(p.name)}**`, p.address ? esc(p.address) : "", [p.gstin ? `GSTIN ${p.gstin}` : "", p.pan ? `PAN ${p.pan}` : ""].filter(Boolean).join(" · ")].filter(Boolean).join("\n");

export interface InvoiceDoc {
  number: string; issueDate: Date; dueDate: Date; supplier: Party; client: Party; placeOfSupply: string; lines: DocLine[]; totals: Totals;
  creditNotes: Array<{ number: string; totalPaise: number }>; tdsPaise: number; paidPaise: number; balancePaise: number;
  notes: string | null; payTo: string[]; upi: string | null; payLink: string | null; cancelled: string | null; draft: boolean;
}

export function invoiceText(d: InvoiceDoc): string {
  const out: string[] = [];
  out.push(`>> Invoice no. **${esc(d.number)}**\n\n>> Date ${formatDate(d.issueDate)} · Due ${formatDate(d.dueDate)}`);
  if (d.draft) out.push(">< **DRAFT: not yet issued**");
  if (d.cancelled) out.push(`>< **CANCELLED** ${esc(d.cancelled)}`);
  out.push(`## From\n${party(d.supplier)}`, `## Bill to\n${party(d.client)}\nPlace of supply: ${esc(d.placeOfSupply)}`);
  out.push(["| Description | SAC | Qty | Rate | Amount |", "|---|---|---|---|---|", ...d.lines.map((l) => `| ${esc(l.description)} | ${esc(l.sac)} | ${esc(l.quantity)} | ${formatRupees(l.ratePaise)} | ${formatRupees(l.amountPaise)} |`)].join("\n"));
  out.push(taxRows(d.totals).join("\n\n"), `>> **Total: ${formatRupees(d.totals.totalPaise)}**`);
  out.push(`${words(d.totals.totalPaise)}`);
  const adj = [
    ...d.creditNotes.map((c) => `Credit note ${esc(c.number)}: less ${formatRupees(c.totalPaise)}`),
    ...(d.tdsPaise > 0 ? [`TDS deducted by the client: less ${formatRupees(d.tdsPaise)}`] : []),
    ...(d.paidPaise > 0 ? [`Received: less ${formatRupees(d.paidPaise)}`] : []),
  ];
  if (adj.length) out.push(adj.map((a) => `>> ${a}`).join("\n\n"), `>> **Balance due: ${formatRupees(d.balancePaise)}**`);
  if (d.notes) out.push(esc(d.notes));
  if (d.payTo.length || d.upi || d.payLink) out.push(["## How to pay", ...d.payTo.map(esc), ...(d.payLink ? [`Pay online: ${d.payLink}`] : [])].join("\n"));
  out.push("---", "This is a computer-generated invoice. Please pay by the due date and quote the invoice number.");
  return out.join("\n\n");
}

export interface ReceiptDoc {
  number: string; issuedAt: Date; supplier: Party; client: Party; invoiceNumber: string; invoiceTotalPaise: number; amountPaise: number; method: string; reference: string | null; paidAt: Date; balanceAfterPaise: number;
}

export function receiptText(d: ReceiptDoc): string {
  return [
    `>> Receipt no. **${esc(d.number)}**\n\n>> Date ${formatDate(d.issuedAt)}`,
    `## Received from\n${party(d.client)}`,
    `## Received by\n${party(d.supplier)}`,
    ["| For | Paid on | By | Reference | Amount |", "|---|---|---|---|---|", `| Invoice ${esc(d.invoiceNumber)} | ${formatDate(d.paidAt)} | ${esc(d.method)} | ${esc(d.reference ?? "-")} | ${formatRupees(d.amountPaise)} |`].join("\n"),
    `>> **Amount received: ${formatRupees(d.amountPaise)}**`,
    words(d.amountPaise),
    d.balanceAfterPaise > 0 ? `Balance still due on invoice ${esc(d.invoiceNumber)}: ${formatRupees(d.balanceAfterPaise)}.` : `Invoice ${esc(d.invoiceNumber)} is paid in full.`,
    "---", "Thank you for your payment. This receipt is computer generated.",
  ].join("\n\n");
}

export interface CreditNoteDoc { number: string; issuedAt: Date; supplier: Party; client: Party; invoiceNumber: string; invoiceDate: Date; reason: string; totals: Totals }

export function creditNoteText(d: CreditNoteDoc): string {
  return [
    `>> Credit note no. **${esc(d.number)}**\n\n>> Date ${formatDate(d.issuedAt)}`,
    `## From\n${party(d.supplier)}`, `## To\n${party(d.client)}`,
    `This credit note reduces invoice **${esc(d.invoiceNumber)}** dated ${formatDate(d.invoiceDate)}.\n\nReason: ${esc(d.reason)}`,
    taxRows(d.totals).join("\n\n"), `>> **Credit total: ${formatRupees(d.totals.totalPaise)}**`, words(d.totals.totalPaise),
    "---", "This is a computer-generated credit note.",
  ].join("\n\n");
}
