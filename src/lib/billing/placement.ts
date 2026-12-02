// T12: the money side of a placement. Pure functions, all amounts in integer paise.
import { computeGst, type GstSplit } from "./gst";
import type { Checked, RawForm } from "@/lib/requisition/rules";

export type FeeKind = "PERCENT" | "FIXED";
export interface FeeTerms { kind: FeeKind; percent: number | null; fixedPaise: number | null; termsDays: number; guaranteeDays: number }

/** The fee for a candidate hired at `annualCtcRupees`, or null when the client has no fee terms. Rounded to the nearest paisa. */
export function placementFeePaise(t: { kind: FeeKind | null; percent: number | null; fixedPaise: number | null }, annualCtcRupees: number): number | null {
  if (!Number.isFinite(annualCtcRupees) || annualCtcRupees <= 0) return null;
  if (t.kind === "PERCENT" && t.percent !== null && t.percent > 0) return Math.round((annualCtcRupees * 100 * t.percent) / 100);
  if (t.kind === "FIXED" && t.fixedPaise !== null && t.fixedPaise > 0) return t.fixedPaise;
  return null;
}

const text = (raw: RawForm, k: string): string => (typeof raw[k] === "string" ? (raw[k] as string).trim() : "");

/** The client's fee terms form. A percentage is 0.01 to 100 with at most two decimals; a fixed fee is in rupees. */
export function parseFeeTerms(raw: RawForm): Checked<{ kind: FeeKind | null; percent: number | null; fixedPaise: number | null; termsDays: number; guaranteeDays: number }> {
  const kindText = text(raw, "kind");
  const kind = kindText === "" ? null : kindText === "PERCENT" || kindText === "FIXED" ? (kindText as FeeKind) : undefined;
  if (kind === undefined) return { ok: false, error: "Choose a percentage of CTC, a fixed fee, or none." };
  const termsDays = Number(text(raw, "termsDays") || 30);
  if (!Number.isInteger(termsDays) || termsDays < 0 || termsDays > 120) return { ok: false, error: "Payment terms must be from 0 to 120 days." };
  const guaranteeDays = Number(text(raw, "guaranteeDays") || 90);
  if (!Number.isInteger(guaranteeDays) || guaranteeDays < 0 || guaranteeDays > 365) return { ok: false, error: "The guarantee must be from 0 to 365 days." };
  let percent: number | null = null;
  let fixedPaise: number | null = null;
  if (kind === "PERCENT") {
    const n = Number(text(raw, "percent"));
    if (!Number.isFinite(n) || n <= 0 || n > 100 || Math.round(n * 100) / 100 !== n) return { ok: false, error: "Enter the percentage of CTC, for example 8.33 (up to two decimals, at most 100)." };
    percent = n;
  } else if (kind === "FIXED") {
    const n = Number(text(raw, "fixed"));
    if (!Number.isFinite(n) || n <= 0 || n > 100_000_000) return { ok: false, error: "Enter the fixed fee in rupees." };
    fixedPaise = Math.round(n * 100);
  }
  return { ok: true, value: { kind, percent, fixedPaise, termsDays, guaranteeDays } };
}

export interface PlacementInvoiceInput { feePaise: number; supplierState: string; clientState: string; issue: Date; termsDays: number; candidate: string; designation: string; ctc: number; terms: { kind: FeeKind | null; percent: number | null } }
export interface PlacementInvoice extends GstSplit { description: string; dueDate: Date }

/** What the draft invoice for a placement says and totals, including GST. */
export function placementInvoice(i: PlacementInvoiceInput): PlacementInvoice {
  const basis = i.terms.kind === "PERCENT" && i.terms.percent !== null ? ` (${i.terms.percent}% of CTC ₹${i.ctc.toLocaleString("en-IN")})` : ` (fixed fee, CTC ₹${i.ctc.toLocaleString("en-IN")})`;
  return { ...computeGst(i.feePaise, i.supplierState, i.clientState), description: `Placement fee: ${i.designation}, ${i.candidate}${basis}`.slice(0, 300), dueDate: new Date(i.issue.getTime() + i.termsDays * 86_400_000) };
}

// ---- Credit notes (T12.3) ---------------------------------------------------------------------------------------

/** How much more can still be credited against an invoice: its subtotal less what earlier credit notes took off. */
export const creditableSubtotalPaise = (invoiceSubtotalPaise: number, earlierCreditSubtotals: number[]): number => Math.max(0, invoiceSubtotalPaise - earlierCreditSubtotals.reduce((a, b) => a + b, 0));

/** A credit for `percent` of the invoice's subtotal, within what is left to credit. Returns the subtotal in paise. */
export function creditSubtotal(invoiceSubtotalPaise: number, earlier: number[], percentText: string): Checked<number> {
  const pct = Number(percentText);
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return { ok: false, error: "Enter the share to credit, from 1 to 100 percent." };
  const left = creditableSubtotalPaise(invoiceSubtotalPaise, earlier);
  if (left <= 0) return { ok: false, error: "This invoice has already been credited in full." };
  const wanted = Math.round((invoiceSubtotalPaise * pct) / 100);
  if (wanted > left) return { ok: false, error: `Only ${Math.round((left / invoiceSubtotalPaise) * 100)}% of this invoice is left to credit.` };
  return { ok: true, value: wanted };
}

export function creditNoteGst(subtotalPaise: number, supplierState: string, placeOfSupply: string): GstSplit {
  return computeGst(subtotalPaise, supplierState, placeOfSupply);
}

// ---- Revenue (T12.4, T12.5) ---------------------------------------------------------------------------------------

export interface RevenueRow { clientId: string; clientName: string; billedPaise: number; paidPaise: number; creditedPaise: number }
export interface RevenueTotals { billedPaise: number; paidPaise: number; creditedPaise: number; netPaise: number }

/** Per client and overall: billed (placement fee invoices), received, credited back, and what is left after credits. T23 reads these. */
export function summarizeRevenue(rows: RevenueRow[]): { perClient: Array<RevenueRow & { netPaise: number; placements: number }>; total: RevenueTotals } {
  const by = new Map<string, RevenueRow & { placements: number }>();
  for (const r of rows) {
    const cur = by.get(r.clientId) ?? { ...r, billedPaise: 0, paidPaise: 0, creditedPaise: 0, placements: 0 };
    cur.billedPaise += r.billedPaise;
    cur.paidPaise += r.paidPaise;
    cur.creditedPaise += r.creditedPaise;
    cur.placements++;
    by.set(r.clientId, cur);
  }
  const perClient = [...by.values()].map((c) => ({ ...c, netPaise: c.billedPaise - c.creditedPaise })).sort((a, b) => b.netPaise - a.netPaise || a.clientName.localeCompare(b.clientName));
  const total = perClient.reduce((t, c) => ({ billedPaise: t.billedPaise + c.billedPaise, paidPaise: t.paidPaise + c.paidPaise, creditedPaise: t.creditedPaise + c.creditedPaise, netPaise: t.netPaise + c.netPaise }), { billedPaise: 0, paidPaise: 0, creditedPaise: 0, netPaise: 0 });
  return { perClient, total };
}
