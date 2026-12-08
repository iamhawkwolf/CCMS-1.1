"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/action-form";
import { isPeriod, monthLabel } from "@/lib/reports/rules";
import { prepareReport, saveNote, savePlan, sendReport } from "@/lib/reports/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

export async function savePlanAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await savePlan(db, ctx, clientId, { enabled: form.get("enabled") === "on", sendDay: Number(str(form, "sendDay")), holdForApproval: form.get("hold") === "on", emails: str(form, "emails"), whatsapp: str(form, "whatsapp") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "report.plan", "Client", clientId);
  revalidatePath("/app/reports");
  return { ok: "Saved." };
}

/** Makes (or refreshes) the draft for a month and opens it. */
export async function prepareAction(form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const clientId = str(form, "clientId"), period = str(form, "period");
  if (!isPeriod(period)) redirect(`/app/reports?error=${encodeURIComponent("Pick a month")}`);
  const res = await prepareReport(db, ctx, clientId, period);
  if (!res.ok) redirect(`/app/reports?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "report.prepare", "MonthlyReport", res.id, { period });
  revalidatePath("/app/reports");
  redirect(`/app/reports/${res.id}`);
}

export async function refreshAction(clientId: string, period: string, _form?: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await prepareReport(db, ctx, clientId, period);
  if (!res.ok) redirect(`/app/reports?error=${encodeURIComponent(res.error)}`);
  revalidatePath(`/app/reports/${res.id}`);
  redirect(`/app/reports/${res.id}`);
}

export async function noteAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await saveNote(db, ctx, id, str(form, "note"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "report.note", "MonthlyReport", id);
  revalidatePath(`/app/reports/${id}`);
  return { ok: "Note saved." };
}

export async function sendAction(id: string, _: FormState, _form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await sendReport(db, ctx, id);
  if (!res.ok) return { error: res.error };
  const r = await db.monthlyReport.findUnique({ where: { id }, select: { period: true } });
  await audit(ctx.consultancyId, ctx.userId, "report.send", "MonthlyReport", id, { period: r?.period ?? null, email: res.email, whatsapp: res.whatsapp });
  revalidatePath("/app/reports");
  revalidatePath(`/app/reports/${id}`);
  const bits = [`${r ? monthLabel(r.period) : "The"} report is saved in the client's portal.`, `${res.email} email${res.email === 1 ? "" : "s"} queued.`, `${res.whatsapp} WhatsApp message${res.whatsapp === 1 ? "" : "s"} queued.`, ...res.warnings];
  return { ok: bits.join("\n") };
}
