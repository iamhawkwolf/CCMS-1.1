"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/action-form";
import { RETENTION } from "@/lib/privacy/rules";
import { erasePerson, saveRetention, setStorageMode, withdrawConsent } from "@/lib/privacy/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

export async function eraseAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("privacy.manage");
  const kind = str(form, "kind"), id = str(form, "id");
  if (kind !== "CANDIDATE" && kind !== "EMPLOYEE") return { error: "Pick a person first" };
  if (str(form, "confirm") !== "ERASE") return { error: "Type ERASE to confirm. This cannot be undone." };
  const res = await erasePerson(db, ctx, kind, id, str(form, "reason"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "privacy.erase", kind === "CANDIDATE" ? "Profile" : "Employee", id, { ...res.counts });
  revalidatePath("/app/privacy");
  return { ok: `Done. Removed ${res.counts.files} file(s), ${res.counts.records} record(s) and ${res.counts.messages} message(s). A log entry without the person's details was kept.` };
}

export async function saveRetentionAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("privacy.manage");
  const rows = RETENTION.map((t) => ({ recordType: t.key, months: Number(str(form, `months_${t.key}`)), enabled: form.get(`on_${t.key}`) === "on" }));
  const res = await saveRetention(db, ctx, rows);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "privacy.retention", "RetentionRule");
  revalidatePath("/app/privacy");
  return { ok: "Saved. The daily clean-up uses these periods." };
}

export async function withdrawAction(form: FormData): Promise<void> {
  const ctx = await requireCan("privacy.manage");
  const id = str(form, "id");
  if (await withdrawConsent(db, ctx, id)) await audit(ctx.consultancyId, ctx.userId, "privacy.consent_withdrawn", "ConsentRecord", id);
  revalidatePath("/app/privacy");
  redirect("/app/privacy?tab=consent");
}

export async function storageAction(form: FormData): Promise<void> {
  const ctx = await requireCan("privacy.manage");
  const clientId = str(form, "clientId"), mode = str(form, "mode");
  const res = await setStorageMode(db, ctx, clientId, mode);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "privacy.storage_mode", "Client", clientId, { mode });
  revalidatePath("/app/privacy");
  redirect("/app/privacy?tab=storage");
}
