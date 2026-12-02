"use server";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { getStore } from "@/lib/storage";
import { checkImage, imageKey, IMAGE_MIME, SIGNATURE_MAX_BYTES } from "@/lib/account/image";
import { toWhatsAppNumber } from "@/lib/whatsapp/phone";
import { createSession } from "@/lib/auth/session";
import { checkPassword } from "@/lib/auth/password";
import { blockedMs, clear, hit, keyFor } from "@/lib/auth/limits";
import { lockMessage } from "@/lib/auth/ratelimit";
import { emailBaseUrl } from "@/lib/email/base-url";
import { sendEmail } from "@/lib/email/send";
import type { UploadFormState } from "../settings/account/actions";

export type ProfileFormState = { error?: string; saved?: boolean; values?: { name: string; phone: string } } | undefined;
export type PasswordFormState = { error?: string; saved?: boolean } | undefined;

export async function saveProfile(_: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const ctx = await requireStaff();
  const name = String(form.get("name") ?? "").trim();
  const rawPhone = String(form.get("phone") ?? "").trim();
  const values = { name, phone: rawPhone };
  if (name.length < 2) return { error: "Enter your name", values };
  // The same number receives WhatsApp deadline alerts, so it must be one WhatsApp can reach.
  const phone = rawPhone === "" ? null : toWhatsAppNumber(rawPhone);
  if (rawPhone !== "" && !phone) return { error: "That does not look like an Indian mobile number", values };
  await db.user.update({ where: { id: ctx.userId }, data: { name, phone } });
  await audit(ctx.consultancyId, ctx.userId, "profile.update", "User", ctx.userId);
  revalidatePath("/app", "layout");
  return { saved: true, values: { name, phone: phone?.replace(/^91/, "") ?? "" } };
}

export async function uploadSignature(_: UploadFormState, form: FormData): Promise<UploadFormState> {
  const ctx = await requireStaff();
  const file = form.get("file");
  if (!(file instanceof File)) return { error: "Choose a signature image" };
  const buf = Buffer.from(await file.arrayBuffer());
  const check = checkImage(buf, SIGNATURE_MAX_BYTES, "signature");
  if (!check.ok) return { error: check.error };
  const old = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { signatureKey: true } });
  const key = imageKey("signatures", ctx.userId, check.kind, crypto.randomUUID().replace(/-/g, "").slice(0, 12));
  try {
    await getStore().put(key, buf, IMAGE_MIME[check.kind]);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The signature could not be stored" };
  }
  await db.user.update({ where: { id: ctx.userId }, data: { signatureKey: key, signatureType: IMAGE_MIME[check.kind] } });
  if (old.signatureKey) await getStore().delete(old.signatureKey).catch(() => undefined);
  await audit(ctx.consultancyId, ctx.userId, "signature.upload", "User", ctx.userId);
  revalidatePath("/app/profile");
  return { saved: true };
}

export async function removeSignature(): Promise<void> {
  const ctx = await requireStaff();
  const u = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { signatureKey: true } });
  if (!u.signatureKey) return;
  await db.user.update({ where: { id: ctx.userId }, data: { signatureKey: null, signatureType: null } });
  await getStore().delete(u.signatureKey).catch(() => undefined);
  await audit(ctx.consultancyId, ctx.userId, "signature.remove", "User", ctx.userId);
  revalidatePath("/app/profile");
}

export async function changePassword(_: PasswordFormState, form: FormData): Promise<PasswordFormState> {
  const ctx = await requireStaff();
  // Demo logins are shared and one-click; changing their password would lock the next visitor out of the typed login.
  if (ctx.isDemo) return { error: "The password cannot be changed in the demo account" };
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  const again = String(form.get("again") ?? "");
  const weak = checkPassword(next, ctx.email);
  if (weak) return { error: weak };
  if (next !== again) return { error: "The two new passwords do not match" };

  // Someone at an unlocked screen could otherwise guess the current password without limit.
  const wait = await blockedMs([keyFor("passwordChange", ctx.userId)]);
  if (wait > 0) return { error: lockMessage(wait) };
  const u = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { passwordHash: true } });
  if (!(await bcrypt.compare(current, u.passwordHash))) {
    const locked = await hit("passwordChange", ctx.userId);
    return { error: locked > 0 ? lockMessage(locked) : "Your current password is not right" };
  }
  if (await bcrypt.compare(next, u.passwordHash)) return { error: "Choose a password you have not used just now" };

  // The new version signs out every other device; this one gets a fresh cookie so you stay signed in.
  await db.user.update({ where: { id: ctx.userId }, data: { passwordHash: await bcrypt.hash(next, 11), sessionVersion: { increment: 1 } } });
  await clear("passwordChange", ctx.userId);
  await createSession(ctx.userId);
  await audit(ctx.consultancyId, ctx.userId, "password.change", "User", ctx.userId);
  after(async () => {
    const base = await emailBaseUrl();
    if (base) await sendEmail({ consultancyId: ctx.consultancyId, to: ctx.email, content: { kind: "password_changed", name: ctx.name, signInUrl: `${base}/login` } }).catch(() => undefined);
  });
  return { saved: true };
}

/** Ends every other sign-in of yours (other browsers and devices) and keeps this one. */
export async function signOutEverywhereElse(): Promise<void> {
  const ctx = await requireStaff();
  // Demo logins are shared by every visitor; ending "other devices" would sign out strangers mid-demo.
  if (ctx.isDemo) redirect("/app/profile");
  await db.user.update({ where: { id: ctx.userId }, data: { sessionVersion: { increment: 1 } } });
  await createSession(ctx.userId);
  await audit(ctx.consultancyId, ctx.userId, "session.sign_out_others", "User", ctx.userId);
  revalidatePath("/app/profile");
  redirect("/app/profile?signedOut=1");
}
