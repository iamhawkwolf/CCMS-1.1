"use server";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clear, blockedMs, clientIp, hit, keyFor } from "@/lib/auth/limits";
import { lockMessage } from "@/lib/auth/ratelimit";
import { completeReset, createReset } from "@/lib/auth/reset-service";
import { RESET_TTL_MINUTES } from "@/lib/auth/reset";
import { emailBaseUrl } from "@/lib/email/base-url";
import { sendEmail } from "@/lib/email/send";
import type { AuthState } from "@/components/auth-form";

export type ForgotState = { error?: string; sent?: boolean; email?: string } | undefined;

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

/**
 * Always answers the same way, whether or not the email has an account, so the page cannot be used to find out who
 * has one. The lookup and the sending happen after the response, so the answer also takes the same time.
 */
export async function requestPasswordReset(_: ForgotState, form: FormData): Promise<ForgotState> {
  const parsed = emailSchema.safeParse(String(form.get("email") ?? ""));
  if (!parsed.success) return { error: "Enter a valid email address" };
  const email = parsed.data;

  const ip = await clientIp();
  const wait = await blockedMs([keyFor("resetEmail", email), ...(ip ? [keyFor("resetIp", ip)] : [])]);
  if (wait > 0) return { error: lockMessage(wait), email };
  await Promise.all([hit("resetEmail", email), ip ? hit("resetIp", ip) : Promise.resolve(0)]);

  after(async () => {
    try {
      const base = await emailBaseUrl();
      if (!base) { console.error("[reset] APP_URL is not set, so no reset link can be emailed"); return; }
      const req = await createReset(db, email);
      if (!req) return;
      const out = await sendEmail({ consultancyId: req.user.consultancyId, to: req.user.email, content: { kind: "password_reset", name: req.user.name, url: `${base}/reset/${req.token}`, minutes: RESET_TTL_MINUTES } });
      await audit(req.user.consultancyId, req.user.id, "password.reset_requested", "User", req.user.id, { email: out.status });
    } catch (e) {
      console.error("[reset] request failed:", e instanceof Error ? e.message : e);
    }
  });
  return { sent: true, email };
}

export async function resetPassword(token: string, _: AuthState, form: FormData): Promise<AuthState> {
  const next = String(form.get("password") ?? "");
  const again = String(form.get("confirm") ?? "");
  if (next !== again) return { error: "The two passwords do not match" };
  const res = await completeReset(db, token, next);
  if (!res.ok) return { error: res.error };

  // A person who just proved they own the mailbox should not stay locked out by earlier wrong guesses.
  await clear("loginEmail", res.user.email);
  await audit(res.user.consultancyId, res.user.id, "password.reset", "User", res.user.id);
  after(async () => {
    const base = await emailBaseUrl();
    if (base) await sendEmail({ consultancyId: res.user.consultancyId, to: res.user.email, content: { kind: "password_changed", name: res.user.name, signInUrl: `${base}/login` } }).catch(() => undefined);
  });
  redirect("/login?reset=1");
}
