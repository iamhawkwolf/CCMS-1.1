// T12: turning a placement into money. The fee comes from the client's terms and the offer's CTC (lib/billing/placement.ts); the
// invoice is a DRAFT the consultant reviews and sends; a credit note reduces an invoice later if the candidate leaves.
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { isFeatureOn } from "@/lib/features/server";
import { invoiceNumber } from "@/lib/billing/gst";
import { creditNoteGst, creditSubtotal, placementFeePaise, placementInvoice, type RevenueRow } from "@/lib/billing/placement";
import { clientScope, type Ctx } from "@/lib/auth/context";

type Actor = Pick<Ctx, "consultancyId" | "plan" | "userId">;
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * On joining (or by hand later): a draft invoice for the placement fee. Made once per offer. Needs the client's fee terms and the
 * invoicing switch on for that client; otherwise it says what is missing and creates nothing.
 */
export async function createPlacementInvoice(a: Actor, offerId: string, now = new Date()): Promise<Result<{ invoiceId: string; number: string; feePaise: number }>> {
  const o = await db.offer.findFirst({ where: { id: offerId, consultancyId: a.consultancyId }, include: { profile: { select: { name: true, requisition: { select: { clientId: true, client: { select: { id: true, state: true, feeKind: true, feePercent: true, feeFixedPaise: true, feeTermsDays: true } } } } } } } });
  if (!o) return { ok: false, error: "That offer was not found." };
  if (o.joining !== "JOINED") return { ok: false, error: "The fee is billed once the candidate has joined." };
  if (o.invoiceId) return { ok: false, error: "A fee invoice was already made for this placement." };
  const client = o.profile.requisition.client;
  if (!(await isFeatureOn("invoicing", a.consultancyId, a.plan, client.id))) return { ok: false, error: "Invoicing is switched off for this client." };
  const fee = placementFeePaise({ kind: client.feeKind, percent: client.feePercent === null ? null : Number(client.feePercent), fixedPaise: client.feeFixedPaise }, o.ctc);
  if (fee === null) return { ok: false, error: "This client has no placement fee terms yet. Set them on the client page, then create the invoice from the placement." };
  const consultancy = await db.consultancy.findUniqueOrThrow({ where: { id: a.consultancyId } });
  const inv = placementInvoice({ feePaise: fee, supplierState: consultancy.state ?? client.state, clientState: client.state, issue: now, termsDays: client.feeTermsDays, candidate: o.profile.name, designation: o.designation, ctc: o.ctc, terms: { kind: client.feeKind, percent: client.feePercent === null ? null : Number(client.feePercent) } });

  try {
    const made = await db.$transaction(async (tx) => {
      // Claimed inside the transaction: two joins recorded at once, or a retry, make one invoice, never two.
      const claim = await tx.offer.updateMany({ where: { id: offerId, invoiceId: null }, data: { invoiceId: "pending" } });
      if (claim.count !== 1) throw new Error("exists");
      const c = await tx.consultancy.update({ where: { id: a.consultancyId }, data: { nextInvoiceNo: { increment: 1 } } });
      const number = invoiceNumber(c.invoicePrefix, c.nextInvoiceNo - 1, now);
      const invoice = await tx.invoice.create({
        data: {
          consultancyId: a.consultancyId, clientId: client.id, number, feeModel: "FIXED", issueDate: now, dueDate: inv.dueDate, placeOfSupply: client.state,
          subtotalPaise: inv.subtotalPaise, cgstPaise: inv.cgstPaise, sgstPaise: inv.sgstPaise, igstPaise: inv.igstPaise, totalPaise: inv.totalPaise,
          lines: { create: { description: inv.description, quantity: 1, ratePaise: fee, amountPaise: fee } },
        },
      });
      await tx.offer.update({ where: { id: offerId }, data: { invoiceId: invoice.id, feePaise: fee } });
      return { id: invoice.id, number };
    });
    await audit(a.consultancyId, a.userId, "invoice.placement", "Invoice", made.id, { offerId, feePaise: fee });
    return { ok: true, invoiceId: made.id, number: made.number, feePaise: fee };
  } catch (e) {
    if (e instanceof Error && e.message === "exists") return { ok: false, error: "A fee invoice was already made for this placement." };
    throw e;
  }
}

/** T12.3: a credit note against an invoice that has been issued, for a share of its subtotal, with the same GST split. */
export async function createCreditNote(ctx: Ctx, invoiceId: string, percentText: string, reason: string, now = new Date()): Promise<Result<{ id: string; number: string }>> {
  const inv = await db.invoice.findFirst({ where: { id: invoiceId, consultancyId: ctx.consultancyId, client: clientScope(ctx) }, include: { creditNotes: { select: { subtotalPaise: true } } } });
  if (!inv) return { ok: false, error: "That invoice was not found." };
  if (inv.status === "DRAFT" || inv.status === "VOID") return { ok: false, error: "A credit note can only be raised against an invoice that has been issued." };
  const why = reason.trim().slice(0, 300);
  if (why.length < 3) return { ok: false, error: "Say why the credit note is being raised." };
  const sub = creditSubtotal(inv.subtotalPaise, inv.creditNotes.map((c) => c.subtotalPaise), percentText);
  if (!sub.ok) return sub;
  const consultancy = await db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId }, select: { state: true } });
  const gst = creditNoteGst(sub.value, consultancy.state ?? inv.placeOfSupply, inv.placeOfSupply);
  const made = await db.$transaction(async (tx) => {
    const c = await tx.consultancy.update({ where: { id: ctx.consultancyId }, data: { nextCreditNoteNo: { increment: 1 } } });
    return tx.creditNote.create({ data: { consultancyId: ctx.consultancyId, invoiceId, clientId: inv.clientId, number: invoiceNumber("CN", c.nextCreditNoteNo - 1, now), reason: why, issueDate: now, ...gst, createdById: ctx.userId } });
  });
  await audit(ctx.consultancyId, ctx.userId, "credit_note.create", "CreditNote", made.id, { invoiceId, totalPaise: gst.totalPaise });
  return { ok: true, id: made.id, number: made.number };
}

export interface PlacementRow {
  offerId: string; requisitionId: string; candidate: string; role: string; clientId: string; clientName: string; joinedOn: Date; ctc: number; feePaise: number | null;
  invoice: { id: string; number: string; status: string; totalPaise: number; paidPaise: number; creditedPaise: number } | null;
  guaranteeEndsOn: Date | null; left: Date | null; replacementRequisitionId: string | null;
}

/** Joined offers at the clients this person can see, newest first, with their invoice, payments and credits. */
export async function loadPlacements(ctx: Ctx, clientIds: string[]): Promise<PlacementRow[]> {
  const rows = await db.offer.findMany({
    where: { consultancyId: ctx.consultancyId, joining: "JOINED", profile: { requisition: { clientId: { in: clientIds } } } },
    orderBy: { joinedOn: "desc" },
    take: 300,
    include: { profile: { select: { name: true, requisition: { select: { id: true, title: true, client: { select: { id: true, name: true } } } } } } },
  });
  const invoiceIds = rows.map((r) => r.invoiceId).filter((x): x is string => !!x && x !== "pending");
  const invoices = invoiceIds.length ? await db.invoice.findMany({ where: { id: { in: invoiceIds }, consultancyId: ctx.consultancyId }, include: { payments: { select: { amountPaise: true } }, creditNotes: { select: { totalPaise: true } } } }) : [];
  const byId = new Map(invoices.map((i) => [i.id, i]));
  return rows.map((r) => {
    const i = r.invoiceId ? byId.get(r.invoiceId) : undefined;
    return {
      offerId: r.id, requisitionId: r.profile.requisition.id, candidate: r.profile.name, role: r.designation, clientId: r.profile.requisition.client.id, clientName: r.profile.requisition.client.name, joinedOn: r.joinedOn!, ctc: r.ctc, feePaise: r.feePaise,
      invoice: i ? { id: i.id, number: i.number, status: i.status, totalPaise: i.totalPaise, paidPaise: i.payments.reduce((a, p) => a + p.amountPaise, 0), creditedPaise: i.creditNotes.reduce((a, c) => a + c.totalPaise, 0) } : null,
      guaranteeEndsOn: r.guaranteeEndsOn, left: r.earlyExitOn, replacementRequisitionId: r.replacementRequisitionId,
    };
  });
}

/** For T23: per placement billed (subtotal of the fee invoice, before GST), received and credited, ready for summarizeRevenue. */
export const toRevenueRows = (rows: PlacementRow[]): RevenueRow[] => rows.filter((r) => r.invoice).map((r) => ({ clientId: r.clientId, clientName: r.clientName, billedPaise: r.invoice!.totalPaise, paidPaise: r.invoice!.paidPaise, creditedPaise: r.invoice!.creditedPaise }));
