"use server";
import { redirect } from "@/lib/flash";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { getClientFor, requireCan, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { PLAN_LIMITS } from "@/lib/features/registry";
import { isFeatureOn } from "@/lib/features/server";
import { ensureComplianceTasks } from "@/lib/services/compliance";
import { audit } from "@/lib/audit";
import { toWhatsAppNumber } from "@/lib/whatsapp/phone";
import { checkClientTaxIds } from "@/lib/account/validate";
import { parseFeeTerms } from "@/lib/billing/placement";
import type { FormState } from "@/components/action-form";

const opt = z.string().trim().transform((v) => (v === "" ? null : v)).nullable().optional();

const clientSchema = z.object({
  name: z.string().trim().min(2, "Enter the company name"),
  state: z.string().trim().length(2, "Pick a state"),
  gstin: opt,
  address: opt,
  pfNumber: opt,
  esiNumber: opt,
  ptNumber: opt,
  tan: opt,
  lwfNumber: opt,
  notes: opt,
});

/** The add-client form shows its error under the fields and keeps what was typed, so every problem is returned, not redirected. */
export async function createClient(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  if (!can(ctx.role, "clients.create")) redirect("/app/clients?error=Only+admins+can+add+clients");

  const parsed = clientSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };

  const ids = checkClientTaxIds({ gstin: parsed.data.gstin, tan: parsed.data.tan, state: parsed.data.state });
  if (ids.error) return { error: ids.error };
  parsed.data.gstin = ids.gstin;
  parsed.data.tan = ids.tan;

  const limit = PLAN_LIMITS[ctx.plan].maxClients;
  // Only clients in use count; archived ones free their place.
  if (limit !== null && (await db.client.count({ where: { consultancyId: ctx.consultancyId, active: true } })) >= limit) {
    return { error: `Your plan allows ${limit} clients at a time. Archive one you no longer work with, or upgrade to add more.` };
  }

  // An optional main contact, so reminders and the portal invitation have someone to go to.
  const cName = String(form.get("contactName") ?? "").trim().slice(0, 120);
  const cEmail = String(form.get("contactEmail") ?? "").trim();
  const cPhoneRaw = String(form.get("contactPhone") ?? "").trim();
  const cTitle = String(form.get("contactTitle") ?? "").trim().slice(0, 80);
  if ((cEmail || cPhoneRaw || cTitle) && !cName) return { error: "Give the contact person a name, or clear their email and phone." };
  if (cEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cEmail)) return { error: "The contact email does not look right." };
  const cPhone = cPhoneRaw ? toWhatsAppNumber(cPhoneRaw) : null;
  if (cPhoneRaw && !cPhone) return { error: "The contact phone needs 10 digits, like 98450 12345." };

  const client = await db.client.create({ data: { ...parsed.data, consultancyId: ctx.consultancyId, ...(cName ? { contacts: { create: { name: cName, email: cEmail || null, phone: cPhone ? `+${cPhone}` : null, title: cTitle || null, isPrimary: true } } } : {}) } });
  // The admin who created the client works it until reassigned.
  await db.clientAssignment.create({ data: { userId: ctx.userId, clientId: client.id } });
  if (await isFeatureOn("compliance_calendar", ctx.consultancyId, ctx.plan, client.id)) await ensureComplianceTasks(client, ctx.userId);
  await audit(ctx.consultancyId, ctx.userId, "client.create", "Client", client.id);
  redirect(`/app/clients/${client.id}`);
}

/** Puts a client away: it stops counting toward the plan limit and drops out of every picker and list, but nothing is deleted. */
export async function archiveClient(clientId: string): Promise<void> {
  const ctx = await requireCan("clients.create");
  const client = await getClientFor(ctx, clientId);
  if (!client) redirect("/app/clients");
  const back = (k: "error" | "notice", m: string) => redirect(`/app/clients/${clientId}?${k}=${encodeURIComponent(m)}`);
  const open = await db.requisition.count({ where: { clientId, status: { in: ["OPEN", "ON_HOLD"] } } });
  if (open > 0) back("error", `${client.name} still has ${open} open or on-hold requisition${open === 1 ? "" : "s"}. Close or cancel ${open === 1 ? "it" : "them"} first, then archive.`);
  await db.client.update({ where: { id: clientId }, data: { active: false } });
  await audit(ctx.consultancyId, ctx.userId, "client.archive", "Client", clientId);
  revalidatePath("/app/clients");
  redirect("/app/clients?notice=" + encodeURIComponent(`${client.name} was archived. Its data is kept, and you can restore it any time.`));
}

/** Brings an archived client back, if the plan has room for it. */
export async function restoreClient(clientId: string): Promise<void> {
  const ctx = await requireCan("clients.create");
  const client = await getClientFor(ctx, clientId);
  if (!client) redirect("/app/clients");
  const limit = PLAN_LIMITS[ctx.plan].maxClients;
  if (limit !== null && (await db.client.count({ where: { consultancyId: ctx.consultancyId, active: true } })) >= limit) {
    redirect(`/app/clients/${clientId}?error=${encodeURIComponent(`Your plan allows ${limit} clients at a time. Archive another client or upgrade to restore this one.`)}`);
  }
  await db.client.update({ where: { id: clientId }, data: { active: true } });
  await audit(ctx.consultancyId, ctx.userId, "client.restore", "Client", clientId);
  revalidatePath("/app/clients");
  redirect(`/app/clients/${clientId}?notice=${encodeURIComponent("Client restored.")}`);
}

export async function regenerateCompliance(clientId: string): Promise<void> {
  const ctx = await requireStaff();
  const client = await getClientFor(ctx, clientId);
  if (!client) redirect("/app/clients");
  if (await isFeatureOn("compliance_calendar", ctx.consultancyId, ctx.plan, client.id)) await ensureComplianceTasks(client, ctx.userId);
  revalidatePath(`/app/clients/${clientId}`);
}

export async function assignConsultant(clientId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("clients.assign");
  const client = await getClientFor(ctx, clientId);
  const userId = String(form.get("userId") ?? "");
  const user = await db.user.findFirst({ where: { id: userId, consultancyId: ctx.consultancyId, role: { not: "CLIENT_USER" } } });
  if (!client || !user) return;
  await db.clientAssignment.upsert({ where: { userId_clientId: { userId, clientId } }, create: { userId, clientId }, update: {} });
  await audit(ctx.consultancyId, ctx.userId, "client.assign", "Client", clientId, { userId });
  revalidatePath(`/app/clients/${clientId}`);
}

/** T9.4: how many days a candidate may sit unreviewed before the client is reminded (then a second reminder at twice that, and the admins are told at three times). */
export async function setReviewReminderDays(clientId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const client = await getClientFor(ctx, clientId);
  if (!client) redirect("/app/clients");
  const days = Number(form.get("days"));
  if (!Number.isInteger(days) || days < 1 || days > 30) redirect(`/app/clients/${clientId}?error=${encodeURIComponent("Enter a whole number of days from 1 to 30.")}`);
  await db.client.update({ where: { id: clientId }, data: { reviewReminderDays: days } });
  await audit(ctx.consultancyId, ctx.userId, "client.review_reminder_days", "Client", clientId, { days });
  revalidatePath(`/app/clients/${clientId}`);
  redirect(`/app/clients/${clientId}?notice=${encodeURIComponent("Fee terms saved.")}`);
}

/** T12.1: what this client pays for a placement: a share of the annual CTC or a fixed fee, how long they have to pay, and the replacement guarantee. */
export async function setFeeTerms(clientId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("fees.manage");
  const client = await getClientFor(ctx, clientId);
  if (!client) redirect("/app/clients");
  const t = parseFeeTerms(Object.fromEntries(form));
  if (!t.ok) redirect(`/app/clients/${clientId}?error=${encodeURIComponent(t.error)}`);
  await db.client.update({ where: { id: clientId }, data: { feeKind: t.value.kind, feePercent: t.value.percent, feeFixedPaise: t.value.fixedPaise, feeTermsDays: t.value.termsDays, guaranteeDays: t.value.guaranteeDays } });
  await audit(ctx.consultancyId, ctx.userId, "client.fee_terms", "Client", clientId, { kind: t.value.kind, percent: t.value.percent, fixedPaise: t.value.fixedPaise });
  revalidatePath(`/app/clients/${clientId}`);
  redirect(`/app/clients/${clientId}`);
}
