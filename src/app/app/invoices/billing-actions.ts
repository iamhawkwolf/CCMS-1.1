"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getClientFor, requireStaff, type Ctx } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { isFeatureOn } from "@/lib/features/server";
import { parseDateInput } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";
import type { FormState } from "@/components/action-form";
import { periodOf } from "@/lib/invoicing/rules";
import {
  addLine, addTimeLines, createRazorpayLink, deletePlan, generateFromPlan, invoiceWhere, issueCreditNote, recordPayment, recordTds, removeLine, savePlan, sendInvoice, voidDraft,
} from "@/lib/invoicing/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)).trim() : "");

/** "1,250.50" rupees as paise. Null when it is not an amount. */
const paise = (raw: string): number | null => {
  const t = raw.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
};
const int = (raw: string): number => (raw === "" ? NaN : Number(raw));

const refresh = (invoiceId?: string) => {
  revalidatePath("/app/invoices");
  revalidatePath("/app/invoices/plans");
  revalidatePath("/app/invoices/ageing");
  revalidatePath("/app/time/report");
  if (invoiceId) revalidatePath(`/app/invoices/${invoiceId}`);
};

/** The signed-in person, once invoicing is known to be on for the invoice's client and they may see that client. */
async function guard(invoiceId: string): Promise<{ ctx: Ctx; clientId: string } | { error: string }> {
  const ctx = await requireStaff();
  const inv = await db.invoice.findFirst({ where: invoiceWhere(ctx, { id: invoiceId }), select: { clientId: true } });
  if (!inv) return { error: "Invoice not found" };
  if (!(await isFeatureOn("invoicing", ctx.consultancyId, ctx.plan, inv.clientId))) return { error: "Invoicing is switched off for this client" };
  return { ctx, clientId: inv.clientId };
}

// ---- fee plans ----------------------------------------------------------------------------------------------------

export async function savePlanAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const startsOn = parseDateInput(str(form, "startsOn"));
  const endsOn = parseDateInput(str(form, "endsOn"));
  if (!startsOn || startsOn === "invalid") return { error: "Pick the date the plan starts" };
  if (endsOn === "invalid") return { error: "The end date is not a real date" };
  const rate = paise(str(form, "rate"));
  const head = str(form, "headcount");
  const res = await savePlan(db, ctx, clientId, {
    feeModel: str(form, "feeModel"), description: str(form, "description"), ratePaise: rate ?? 0, sac: str(form, "sac") || "998512", dueDays: int(str(form, "dueDays")), dayOfMonth: int(str(form, "dayOfMonth")),
    autoDraft: form.get("autoDraft") === "on", startsOn, endsOn, active: form.get("active") === "on", headcount: head ? int(head) : null,
  });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "feeplan.save", "Client", clientId);
  refresh();
  return { ok: "Saved." };
}

export async function deletePlanAction(clientId: string, _form?: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await deletePlan(db, ctx, clientId);
  if (!res.ok) redirect(`/app/invoices/plans?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "feeplan.delete", "Client", clientId);
  refresh();
  redirect("/app/invoices/plans");
}

/** Drafts this month's invoice from the plan now, instead of waiting for the day. Repeating it opens the one already drafted. */
export async function generateNowAction(clientId: string, _form?: FormData): Promise<void> {
  const ctx = await requireStaff();
  const client = await getClientFor(ctx, clientId);
  const plan = client ? await db.feePlan.findUnique({ where: { clientId } }) : null;
  if (!client || !plan) redirect(`/app/invoices/plans?error=${encodeURIComponent("No fee plan for that client")}`);
  if (!(await isFeatureOn("invoicing", ctx.consultancyId, ctx.plan, clientId))) redirect(`/app/invoices/plans?error=${encodeURIComponent("Invoicing is switched off for this client")}`);
  const now = new Date();
  const period = periodOf(now);
  const res = await generateFromPlan(db, plan, period, now, { through: now });
  if (!res.ok) redirect(`/app/invoices/plans?error=${encodeURIComponent(res.error)}`);
  if (!res.id) redirect(`/app/invoices/plans?error=${encodeURIComponent(`Nothing was drafted: ${res.skipped ?? "nothing to bill"}`)}`);
  if (!res.skipped) {
    await db.feePlan.update({ where: { clientId }, data: { lastPeriod: period } });
    await audit(ctx.consultancyId, ctx.userId, "invoice.create", "Invoice", res.id, { plan: plan.id, period });
  }
  refresh(res.id);
  redirect(`/app/invoices/${res.id}`);
}

// ---- drafts ---------------------------------------------------------------------------------------------------------------

export async function addLineAction(invoiceId: string, _: FormState, form: FormData): Promise<FormState> {
  const g = await guard(invoiceId);
  if ("error" in g) return { error: g.error };
  const res = await addLine(db, g.ctx, invoiceId, { description: str(form, "description"), quantity: int(str(form, "quantity")), ratePaise: paise(str(form, "rate")) ?? 0, sac: str(form, "sac") || "998512" });
  if (!res.ok) return { error: res.error };
  await audit(g.ctx.consultancyId, g.ctx.userId, "invoice.line", "Invoice", invoiceId);
  refresh(invoiceId);
  return { ok: "Line added." };
}

export async function removeLineAction(invoiceId: string, lineId: string, _form?: FormData): Promise<void> {
  const g = await guard(invoiceId);
  if ("error" in g) redirect(`/app/invoices/${invoiceId}?error=${encodeURIComponent(g.error)}`);
  const res = await removeLine(db, g.ctx, invoiceId, lineId);
  if (!res.ok) redirect(`/app/invoices/${invoiceId}?error=${encodeURIComponent(res.error)}`);
  await audit(g.ctx.consultancyId, g.ctx.userId, "invoice.line.remove", "Invoice", invoiceId);
  refresh(invoiceId);
}

export async function addTimeAction(invoiceId: string, _: FormState, form: FormData): Promise<FormState> {
  const g = await guard(invoiceId);
  if ("error" in g) return { error: g.error };
  const rate = paise(str(form, "rate"));
  if (rate === null || rate <= 0) return { error: "Enter the hourly rate in rupees" };
  const res = await addTimeLines(db, g.ctx, invoiceId, rate);
  if (!res.ok) return { error: res.error };
  await audit(g.ctx.consultancyId, g.ctx.userId, "invoice.time", "Invoice", invoiceId, { lines: res.lines, minutes: res.minutes });
  refresh(invoiceId);
  return { ok: `Added ${res.lines} line${res.lines === 1 ? "" : "s"} for ${Math.floor(res.minutes / 60)}h ${res.minutes % 60}m of tracked time.` };
}

export async function voidAction(invoiceId: string, _: FormState, form: FormData): Promise<FormState> {
  const g = await guard(invoiceId);
  if ("error" in g) return { error: g.error };
  const res = await voidDraft(db, g.ctx, invoiceId, str(form, "reason"));
  if (!res.ok) return { error: res.error };
  await audit(g.ctx.consultancyId, g.ctx.userId, "invoice.void", "Invoice", invoiceId, { reason: str(form, "reason").slice(0, 200) });
  refresh(invoiceId);
  return { ok: "Cancelled." };
}

// ---- sending and payment ------------------------------------------------------------------------------------

export async function sendAction(invoiceId: string, _: FormState, form: FormData): Promise<FormState> {
  const g = await guard(invoiceId);
  if ("error" in g) return { error: g.error };
  const email = form.get("email") === "on", whatsapp = form.get("whatsapp") === "on";
  const res = await sendInvoice(db, g.ctx, invoiceId, { email, whatsapp });
  if (!res.ok) return { error: res.error };
  await audit(g.ctx.consultancyId, g.ctx.userId, "invoice.send", "Invoice", invoiceId, { email: res.email, whatsapp: res.whatsapp });
  refresh(invoiceId);
  const bits = [`Marked as sent.`, email ? `${res.email} email${res.email === 1 ? "" : "s"} queued.` : "", whatsapp ? `${res.whatsapp} WhatsApp message${res.whatsapp === 1 ? "" : "s"} queued.` : "", ...res.warnings].filter(Boolean);
  return { ok: bits.join("\n") };
}

export async function paymentAction(invoiceId: string, _: FormState, form: FormData): Promise<FormState> {
  const g = await guard(invoiceId);
  if ("error" in g) return { error: g.error };
  const amount = paise(str(form, "amount"));
  if (amount === null) return { error: "Enter the amount in rupees" };
  const paidOn = parseDateInput(str(form, "paidOn"));
  if (paidOn === "invalid") return { error: "The payment date is not a real date" };
  if (paidOn && paidOn.getTime() > istToday(new Date()).getTime()) return { error: "The payment date cannot be in the future" };
  const res = await recordPayment(db, invoiceWhere(g.ctx, { id: invoiceId }), { amountPaise: amount, method: str(form, "method"), reference: str(form, "reference"), paidAt: paidOn ? new Date(paidOn.getTime() + 12 * 3_600_000) : undefined });
  if (!res.ok) return { error: res.error };
  await audit(g.ctx.consultancyId, g.ctx.userId, "invoice.payment", "Invoice", invoiceId, { amountPaise: amount, receipt: res.receiptNumber });
  refresh(invoiceId);
  return { ok: `Payment recorded. Receipt ${res.receiptNumber} issued.` };
}

export async function tdsAction(invoiceId: string, _: FormState, form: FormData): Promise<FormState> {
  const g = await guard(invoiceId);
  if ("error" in g) return { error: g.error };
  const res = await recordTds(db, g.ctx, invoiceId, { amountPaise: paise(str(form, "tds")), section: str(form, "section") });
  if (!res.ok) return { error: res.error };
  await audit(g.ctx.consultancyId, g.ctx.userId, "invoice.tds", "Invoice", invoiceId, { tds: str(form, "tds"), section: str(form, "section") });
  refresh(invoiceId);
  return { ok: "TDS recorded." };
}

export async function creditNoteAction(invoiceId: string, _: FormState, form: FormData): Promise<FormState> {
  const g = await guard(invoiceId);
  if ("error" in g) return { error: g.error };
  const full = form.get("full") === "on";
  const res = await issueCreditNote(db, g.ctx, invoiceId, { subtotalPaise: paise(str(form, "amount")), reason: str(form, "reason"), full });
  if (!res.ok) return { error: res.error };
  await audit(g.ctx.consultancyId, g.ctx.userId, "invoice.credit", "Invoice", invoiceId, { number: res.number, full, reason: str(form, "reason").slice(0, 200) });
  refresh(invoiceId);
  return { ok: res.cancelled ? `Credit note ${res.number} issued. The invoice is cancelled.` : `Credit note ${res.number} issued.` };
}

export async function paymentLinkAction(invoiceId: string, _form?: FormData): Promise<void> {
  const g = await guard(invoiceId);
  if ("error" in g) redirect(`/app/invoices/${invoiceId}?error=${encodeURIComponent(g.error)}`);
  const res = await createRazorpayLink(db, g.ctx, invoiceId);
  if (!res.ok) redirect(`/app/invoices/${invoiceId}?error=${encodeURIComponent(res.error)}`);
  await audit(g.ctx.consultancyId, g.ctx.userId, "invoice.paylink", "Invoice", invoiceId);
  refresh(invoiceId);
}

/** Sends every ticked draft on its own and reports how many went and why the others did not (T26.3). */
export async function bulkSendAction(form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const back = String(form.get("back") ?? "");
  const base = back.startsWith("/app/invoices") ? back : "/app/invoices";
  const sep = base.includes("?") ? "&" : "?";
  const ids = [...new Set(form.getAll("id").filter((v): v is string => typeof v === "string"))].slice(0, 100);
  if (ids.length === 0) redirect(`${base}${sep}error=${encodeURIComponent("Tick at least one draft first")}`);
  const email = form.get("email") === "on", whatsapp = form.get("whatsapp") === "on";
  let sent = 0;
  const left: string[] = [];
  for (const id of ids) {
    const g = await guard(id);
    if ("error" in g) { left.push(`${id.slice(-6)}: ${g.error}`); continue; }
    const res = await sendInvoice(db, g.ctx, id, { email, whatsapp });
    if (!res.ok) { left.push(res.error); continue; }
    await audit(ctx.consultancyId, ctx.userId, "invoice.send", "Invoice", id, { email: res.email, whatsapp: res.whatsapp });
    sent++;
  }
  refresh();
  const notice = [`${sent} invoice${sent === 1 ? "" : "s"} sent.`, ...(left.length ? [`${left.length} left as drafts:`, ...left.slice(0, 5)] : [])].join("\n");
  redirect(`${base}${sep}notice=${encodeURIComponent(notice)}`);
}
