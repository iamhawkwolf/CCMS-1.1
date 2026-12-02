"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { getStore } from "@/lib/storage";
import { checkImage, imageKey, IMAGE_MIME, LOGO_MAX_BYTES } from "@/lib/account/image";
import { parseBusiness } from "@/lib/account/validate";

/** What the forms on the account page get back. Field errors keep what was typed, so nothing is lost on a mistake. */
export type BusinessFormState = { errors?: Record<string, string>; values?: Record<string, string>; saved?: boolean } | undefined;
export type UploadFormState = { error?: string; saved?: boolean } | undefined;

export async function saveBusiness(_: BusinessFormState, form: FormData): Promise<BusinessFormState> {
  const ctx = await requireCan("settings.manage");
  const values = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  const res = parseBusiness(values);
  if (!res.ok) return { errors: res.errors as Record<string, string>, values };
  await db.consultancy.update({ where: { id: ctx.consultancyId }, data: res.data });
  await audit(ctx.consultancyId, ctx.userId, "business.update", "Consultancy", ctx.consultancyId);
  revalidatePath("/app", "layout");
  return { saved: true, values };
}

export async function uploadLogo(_: UploadFormState, form: FormData): Promise<UploadFormState> {
  const ctx = await requireCan("settings.manage");
  const file = form.get("file");
  if (!(file instanceof File)) return { error: "Choose a logo file" };
  const buf = Buffer.from(await file.arrayBuffer());
  const check = checkImage(buf, LOGO_MAX_BYTES, "logo");
  if (!check.ok) return { error: check.error };

  const old = await db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId }, select: { logoKey: true } });
  const key = imageKey("logos", ctx.consultancyId, check.kind, crypto.randomUUID().replace(/-/g, "").slice(0, 12));
  try {
    await getStore().put(key, buf, IMAGE_MIME[check.kind]);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The logo could not be stored" };
  }
  await db.consultancy.update({ where: { id: ctx.consultancyId }, data: { logoKey: key, logoType: IMAGE_MIME[check.kind], logoUpdatedAt: new Date() } });
  if (old.logoKey) await getStore().delete(old.logoKey).catch(() => undefined);
  await audit(ctx.consultancyId, ctx.userId, "logo.upload", "Consultancy", ctx.consultancyId);
  revalidatePath("/app", "layout");
  return { saved: true };
}

export async function removeLogo(): Promise<void> {
  const ctx = await requireCan("settings.manage");
  const c = await db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId }, select: { logoKey: true } });
  if (!c.logoKey) return;
  await db.consultancy.update({ where: { id: ctx.consultancyId }, data: { logoKey: null, logoType: null, logoUpdatedAt: null } });
  await getStore().delete(c.logoKey).catch(() => undefined);
  await audit(ctx.consultancyId, ctx.userId, "logo.remove", "Consultancy", ctx.consultancyId);
  revalidatePath("/app", "layout");
}

/** Hides the first-run checklist from the dashboard. It stays reachable from Settings. */
export async function dismissSetup(): Promise<void> {
  const ctx = await requireCan("settings.manage");
  await db.consultancy.update({ where: { id: ctx.consultancyId }, data: { setupDismissedAt: new Date() } });
  revalidatePath("/app");
}
