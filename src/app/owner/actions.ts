"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "@/lib/flash";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireOwner } from "@/lib/owner/guard";
import { baseUrl, inviteLink } from "@/lib/team/url";
import { addCustomer, deleteCustomer, cancelAutoDebit, changePlan, reactivateCustomer, recordManualPayment, startAutoDebit, suspendCustomer } from "@/lib/owner/service";
import { parseManualPayment } from "@/lib/owner/rules";
import { ensureStarters } from "@/lib/docs/service";
import { describeOutcome, sendEmail } from "@/lib/email/send";
import { INVITE_TTL_DAYS } from "@/lib/team/invites";
import { sendTestAlert } from "@/lib/ops/test-alert";
import type { FormState } from "@/components/action-form";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");
const refresh = (id?: string) => { revalidatePath("/owner"); if (id) revalidatePath(`/owner/${id}`); };

/** What the add-customer form gets back. The link is shown once, right after it is made. */
export type AddCustomerState = { error?: string; link?: string; email?: string; /** What happened when the invitation was emailed. */ emailed?: { ok: boolean; message: string } } | undefined;

export async function addCustomerAction(_: AddCustomerState, form: FormData): Promise<AddCustomerState> {
  const ctx = await requireOwner();
  const res = await addCustomer(db, ctx.userId, { name: str(form, "name"), adminName: str(form, "adminName"), adminEmail: str(form, "adminEmail"), plan: str(form, "plan"), billingEmail: str(form, "billingEmail") });
  if (!res.ok) return { error: res.error };
  await audit(res.consultancyId, ctx.userId, "owner.customer_add", "Consultancy", res.consultancyId, { plan: str(form, "plan") });
  await ensureStarters(db, res.consultancyId, ctx.userId).catch(() => 0); // so the new customer can make offer letters straight away
  refresh();
  const email = str(form, "adminEmail").trim().toLowerCase();
  const link = inviteLink(await baseUrl(), res.token);
  // The link is still shown on screen, so an email that fails never blocks the new customer.
  let emailed: { ok: boolean; message: string };
  try {
    const out = await sendEmail({ consultancyId: res.consultancyId, to: email, content: { kind: "invite", inviteeName: str(form, "adminName").trim(), inviterName: "Banyanroot", roleLabel: `the first admin of ${str(form, "name").trim()}`, clientName: null, url: link, days: INVITE_TTL_DAYS } });
    emailed = { ok: out.ok && out.status === "SENT", message: describeOutcome(out) };
  } catch { emailed = { ok: false, message: "The email could not be sent. Send the link below yourself." }; }
  await audit(res.consultancyId, ctx.userId, "owner.customer_invite_email", "Consultancy", res.consultancyId, { ok: emailed.ok });
  return { link, email, emailed };
}

export async function changePlanAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireOwner();
  const to = str(form, "plan");
  const before = await db.consultancy.findUnique({ where: { id }, select: { plan: true } });
  const res = await changePlan(db, id, to);
  if (!res.ok) return { error: res.error };
  await audit(id, ctx.userId, "owner.plan_change", "Consultancy", id, { from: before?.plan ?? null, to });
  refresh(id);
  return { ok: `Plan changed to ${to}. ${res.note ?? ""}`.trim() };
}

export async function suspendAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireOwner();
  const reason = str(form, "reason");
  const res = await suspendCustomer(db, id, reason);
  if (!res.ok) return { error: res.error };
  await audit(id, ctx.userId, "owner.suspend", "Consultancy", id, { reason: reason.trim().slice(0, 300) });
  refresh(id);
  return { ok: "Paused. Nobody from this consultancy can sign in, and its links show an account-paused page." };
}

export async function deleteCustomerAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireOwner();
  const res = await deleteCustomer(db, id, str(form, "confirmName"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "owner.customer_delete", "Consultancy", id, { name: res.name });
  revalidatePath("/owner");
  redirect("/owner?notice=" + encodeURIComponent(`Deleted ${res.name}.`));
}

export async function reactivateAction(id: string, _: FormState): Promise<FormState> {
  const ctx = await requireOwner();
  const res = await reactivateCustomer(db, id);
  if (!res.ok) return { error: res.error };
  await audit(id, ctx.userId, "owner.reactivate", "Consultancy", id);
  refresh(id);
  return { ok: "Switched back on." };
}

export async function recordPaymentAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireOwner();
  const parsed = parseManualPayment({ amount: str(form, "amount"), paidOn: str(form, "paidOn"), method: str(form, "method"), reference: str(form, "reference"), periodFrom: str(form, "periodFrom"), periodTo: str(form, "periodTo"), note: str(form, "note") });
  if (!parsed.ok) return { error: parsed.error };
  const res = await recordManualPayment(db, id, ctx.userId, parsed.value);
  if (!res.ok) return { error: res.error };
  await audit(id, ctx.userId, "owner.payment_record", "BillingPayment", undefined, { amountPaise: parsed.value.amountPaise, method: parsed.value.method, periodTo: parsed.value.periodTo.toISOString().slice(0, 10) });
  refresh(id);
  return { ok: `Recorded. Paid until ${res.paidUntil.toISOString().slice(0, 10)}.` };
}

export async function startAutoDebitAction(id: string, _: FormState): Promise<FormState> {
  const ctx = await requireOwner();
  const res = await startAutoDebit(db, id);
  if (!res.ok) return { error: res.error };
  await audit(id, ctx.userId, "owner.autodebit_start", "BillingSubscription", id);
  refresh(id);
  return { ok: "Auto-debit made. Send the customer the authorisation link shown below." };
}

export async function cancelAutoDebitAction(id: string, _: FormState): Promise<FormState> {
  const ctx = await requireOwner();
  const res = await cancelAutoDebit(db, id);
  if (!res.ok) return { error: res.error };
  await audit(id, ctx.userId, "owner.autodebit_cancel", "BillingSubscription", id);
  refresh(id);
  return { ok: "Auto-debit cancelled. Nothing more will be charged." };
}

/** Sends a labelled test message to the error-alert webhook so the owner can see it works. */
export async function testAlertAction(_: FormState, __: FormData): Promise<FormState> {
  const ctx = await requireOwner();
  const res = await sendTestAlert(process.env.ERROR_WEBHOOK_URL);
  await audit(ctx.consultancyId, ctx.userId, "owner.test_alert", "System", "alerts", { ok: res.ok });
  return res.ok ? { ok: res.message } : { error: res.message };
}
