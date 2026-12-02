"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/action-form";
import { baseUrl } from "@/lib/team/url";
import { employeeFor } from "@/lib/hr/service";
import { moduleOn } from "@/lib/hr/gate";
import type { UploadedFile } from "@/lib/vault/service";
import {
  addItem, completeOnboarding, createDocRequest, deleteBgv, queueRequestMessages, removeItem, requestLink, saveBgv, saveTemplate, sendWelcome, setItemDone, startFromJoined, startOnboarding, tokenOf, withdrawRequest,
} from "@/lib/hr/onboarding-service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");
const page = (employeeId: string) => revalidatePath(`/app/employees/${employeeId}/onboarding`);

async function gate(employeeId?: string) {
  const ctx = await requireCan("employees.manage");
  const e = employeeId ? await employeeFor(db, ctx, employeeId) : null;
  if (!(await moduleOn(ctx, "onboarding", e?.clientId))) throw new Error("Onboarding is switched off");
  return { ctx, e };
}

export async function startFromJoinedAction(profileId: string): Promise<void> {
  const { ctx } = await gate();
  const res = await startFromJoined(db, ctx, profileId);
  if (!res.ok) redirect(`/app/onboarding?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "onboarding.start", "Employee", res.employeeId, { profileId });
  revalidatePath("/app/onboarding");
  revalidatePath("/app/employees");
  redirect(`/app/employees/${res.employeeId}/onboarding`);
}

export async function startOnboardingAction(employeeId: string): Promise<void> {
  const { ctx } = await gate(employeeId);
  const res = await startOnboarding(db, ctx, employeeId);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "onboarding.start", "Employee", employeeId);
  page(employeeId);
  revalidatePath("/app/onboarding");
}

export async function toggleItemAction(itemId: string, done: boolean): Promise<void> {
  const { ctx } = await gate();
  const res = await setItemDone(db, ctx, itemId, done);
  if (res.ok) page(res.employeeId);
}

export async function addItemAction(employeeId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const res = await addItem(db, ctx, employeeId, "ONBOARDING", { category: str(form, "category"), title: str(form, "title"), owner: str(form, "owner"), dueOn: str(form, "dueOn") });
  if (!res.ok) return { error: res.error };
  page(employeeId);
  return { ok: "Added." };
}

export async function removeItemAction(itemId: string): Promise<void> {
  const { ctx } = await gate();
  const res = await removeItem(db, ctx, itemId);
  if (res.ok) page(res.employeeId);
}

export async function completeOnboardingAction(employeeId: string): Promise<void> {
  const { ctx } = await gate(employeeId);
  const res = await completeOnboarding(db, ctx, employeeId);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "onboarding.complete", "Employee", employeeId);
  page(employeeId);
  revalidatePath("/app/onboarding");
  revalidatePath(`/app/employees/${employeeId}`);
}

export async function saveTemplateAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate();
  const res = await saveTemplate(db, ctx, clientId, str(form, "items"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "onboarding.template", "Client", clientId, { items: res.count });
  revalidatePath("/app/onboarding/checklist");
  return { ok: str(form, "items").trim() ? `Saved ${res.count} tasks. New joiners at this client get this list; people already onboarding keep theirs.` : "Back to the standard list." };
}

// ── Document requests ────────────────────────────────────────────────────────

export async function createRequestAction(employeeId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx, e } = await gate(employeeId);
  if (!e) return { error: "Employee not found" };
  const keys = form.getAll("item").map(String);
  const res = await createDocRequest(db, ctx, employeeId, keys, Number(str(form, "days")) || 14);
  if (!res.ok) return { error: res.error };
  const base = await baseUrl();
  const link = requestLink(base, res.token);
  let sent = "";
  if (form.get("send") === "on") {
    const q = await queueRequestMessages({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: e.clientId, consultancyName: ctx.consultancyName, clientName: e.client.name, employee: { id: e.id, name: e.name, phone: e.phone, email: e.email }, requestId: res.id, token: res.token, base, expiresAt: res.expiresAt, kind: "doc_request", round: 0 });
    const via = [q.whatsapp === "queued" ? "WhatsApp" : "", q.email === "queued" ? "email" : ""].filter(Boolean).join(" and ");
    if (via) await db.docRequest.update({ where: { id: res.id }, data: { lastReminderAt: new Date() } });
    sent = via ? ` Sent by ${via}.` : " Nothing could be sent (no phone or email, or messages are switched off for this client): copy the link instead.";
  }
  await audit(ctx.consultancyId, ctx.userId, "onboarding.request", "Employee", employeeId, { items: keys.length, days: Number(str(form, "days")) });
  page(employeeId);
  return { ok: `Link ready: ${link}${sent ? "\n" + sent.trim() : ""}` };
}

export async function resendRequestAction(employeeId: string, requestId: string, _: FormState): Promise<FormState> {
  const { ctx, e } = await gate(employeeId);
  if (!e) return { error: "Employee not found" };
  const r = await db.docRequest.findFirst({ where: { id: requestId, employeeId, completedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } });
  if (!r) return { error: "That request is no longer open" };
  let token: string | null;
  try { token = tokenOf(r); } catch { return { error: "The stored link cannot be read. ENCRYPTION_KEY may be missing or changed. Make a new request." }; }
  if (!token) return { error: "Make a new request" };
  const q = await queueRequestMessages({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: e.clientId, consultancyName: ctx.consultancyName, clientName: e.client.name, employee: { id: e.id, name: e.name, phone: e.phone, email: e.email }, requestId: r.id, token, base: await baseUrl(), expiresAt: r.expiresAt, kind: "doc_request", round: 1000 + Math.floor(Date.now() / 60_000) });
  const via = [q.whatsapp === "queued" ? "WhatsApp" : "", q.email === "queued" ? "email" : ""].filter(Boolean).join(" and ");
  if (via) await db.docRequest.update({ where: { id: r.id }, data: { lastReminderAt: new Date() } });
  return via ? { ok: `Sent again by ${via}.` } : { error: "Nothing could be sent (no phone or email, or messages are switched off for this client)." };
}

export async function withdrawRequestAction(employeeId: string, requestId: string): Promise<void> {
  const { ctx } = await gate(employeeId);
  const res = await withdrawRequest(db, ctx, requestId);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "onboarding.request_withdrawn", "DocRequest", requestId);
  page(employeeId);
}

// ── Background checks and welcome ────────────────────────────────────────────

async function reportOf(form: FormData): Promise<UploadedFile | null> {
  const f = form.get("report");
  if (!(f instanceof File) || f.size === 0) return null;
  return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
}

export async function saveBgvAction(employeeId: string, checkId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const res = await saveBgv(db, ctx, employeeId, checkId, { kind: str(form, "kind"), vendor: str(form, "vendor"), requestedOn: str(form, "requestedOn"), status: str(form, "status"), completedOn: str(form, "completedOn"), note: str(form, "note") }, await reportOf(form));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "onboarding.bgv", "Employee", employeeId, { kind: str(form, "kind"), status: str(form, "status") });
  page(employeeId);
  return { ok: "Saved." };
}

export async function deleteBgvAction(checkId: string): Promise<void> {
  const { ctx } = await gate();
  const res = await deleteBgv(db, ctx, checkId);
  if (res.ok) page(res.employeeId);
}

export async function sendWelcomeAction(employeeId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const res = await sendWelcome(db, ctx, employeeId, str(form, "details"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "onboarding.welcome", "Employee", employeeId);
  page(employeeId);
  return { ok: `Welcome message queued by ${res.sent}.` };
}
