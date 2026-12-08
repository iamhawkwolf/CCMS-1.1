"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { redirect } from "next/navigation";
import { requireCan, requireStaff } from "@/lib/auth/context";
import type { FormState } from "@/components/action-form";
import { audit } from "@/lib/audit";
import { savePrefs } from "@/lib/portal/service";
import { removeOptOut, retryNotifications } from "@/lib/notifications/service";
import { toWhatsAppNumber } from "@/lib/whatsapp/phone";

export async function markAllRead(): Promise<void> {
  const ctx = await requireStaff();
  await db.notification.updateMany({ where: { channel: "IN_APP", to: ctx.userId, readAt: null, status: { not: "SKIPPED" } }, data: { readAt: new Date() } });
  revalidatePath("/app", "layout");
}

/** Lets a team member receive their deadline alerts on WhatsApp too. Empty clears the number. */
export async function saveWhatsAppNumber(form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const raw = String(form.get("phone") ?? "").trim();
  if (raw === "") {
    await db.user.update({ where: { id: ctx.userId }, data: { phone: null } });
  } else {
    const normalised = toWhatsAppNumber(raw);
    if (!normalised) redirect(`/app/inbox?error=${encodeURIComponent("That does not look like an Indian mobile number")}`);
    await db.user.update({ where: { id: ctx.userId }, data: { phone: normalised } });
  }
  revalidatePath("/app/inbox");
  redirect("/app/inbox?saved=1");
}

// ---- T25: preferences, delivery screen ------------------------------------------------------------------------------------------


export async function staffPrefsAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const hour = (k: string): number | null => { const v = String(form.get(k) ?? ""); return v === "" ? null : Number(v); };
  const res = await savePrefs(db, ctx.userId, { emailOn: form.get("emailOn") === "on", whatsappOn: form.get("whatsappOn") === "on", inAppOn: form.get("inAppOn") === "on", quietStart: hour("quietStart"), quietEnd: hour("quietEnd"), mutedTemplates: form.getAll("muted").map(String) });
  if (!res.ok) return { error: res.error };
  revalidatePath("/app/inbox");
  return { ok: "Saved." };
}

export async function retryAction(form: FormData): Promise<void> {
  const ctx = await requireCan("notifications.manage");
  const id = String(form.get("id") ?? "");
  const n = await retryNotifications(db, ctx, id === "all" ? "all" : [id]);
  await audit(ctx.consultancyId, ctx.userId, "notification.retry", "Notification", id === "all" ? undefined : id, { count: n });
  revalidatePath("/app/inbox");
  redirect(`/app/inbox?tab=delivery&retried=${n}`);
}

export async function removeOptOutAction(form: FormData): Promise<void> {
  const ctx = await requireCan("notifications.manage");
  const email = String(form.get("email") ?? "");
  await removeOptOut(db, ctx, email);
  await audit(ctx.consultancyId, ctx.userId, "notification.optout_removed", "EmailOptOut", undefined, { email });
  revalidatePath("/app/inbox");
  redirect("/app/inbox?tab=delivery");
}
