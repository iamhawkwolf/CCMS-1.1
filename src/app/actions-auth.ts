"use server";
import bcrypt from "bcryptjs";
import { redirect } from "@/lib/flash";
import { z } from "zod";
import { db } from "@/lib/db";
import { createSession, destroySession } from "@/lib/auth/session";
import { signupOpen } from "@/lib/demo/mode";
import { blockedMs, clear, clientIp, hit, keyFor } from "@/lib/auth/limits";
import { lockMessage } from "@/lib/auth/ratelimit";
import { checkPassword } from "@/lib/auth/password";
import type { AuthState } from "@/components/auth-form";

let dummy: Promise<string> | undefined;
/** A throwaway hash with the same cost as real ones, built once. */
const dummyHash = (): Promise<string> => (dummy ??= bcrypt.hash("not-a-real-password", 11));

const loginSchema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()), password: z.string().min(1) });

const signupSchema = z.object({
  consultancy: z.string().trim().min(2, "Enter your consultancy name"),
  name: z.string().trim().min(2, "Enter your name"),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email")),
  password: z.string().min(8, "Password needs at least 8 characters").max(200),
});

export async function login(_: AuthState, form: FormData): Promise<AuthState> {
  const keep = { email: String(form.get("email") ?? "") };
  const parsed = loginSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Enter your email and password", values: keep };
  const { email, password } = parsed.data;

  // Too many wrong tries for this email, or from this address, and we stop checking for a while.
  const ip = await clientIp();
  const waitMs = await blockedMs([keyFor("loginEmail", email), ...(ip ? [keyFor("loginIp", ip)] : [])]);
  if (waitMs > 0) return { error: lockMessage(waitMs), values: keep };

  const user = await db.user.findUnique({ where: { email }, include: { consultancy: { select: { status: true } }, client: { select: { active: true } } } });
  // Always run one password check, even for an unknown email, so the time taken does not reveal which emails exist.
  const ok = await bcrypt.compare(password, user?.passwordHash ?? (await dummyHash()));
  // Same message for unknown email and wrong password, so accounts cannot be probed.
  if (!user || !user.active || !ok) {
    const locked = Math.max(await hit("loginEmail", email), ip ? await hit("loginIp", ip) : 0);
    return { error: locked > 0 ? lockMessage(locked) : "Email or password is incorrect", values: keep };
  }
  await clear("loginEmail", email);
  // T45: the password was right, so it is safe to say why the account cannot be used. Paused by the owner; the data is kept.
  if (user.consultancy.status === "SUSPENDED") redirect("/paused");
  if (user.client && !user.client.active) return { error: "This company's access is switched off. Ask your consultancy to restore it.", values: keep };
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await createSession(user.id);
  redirect(user.role === "CLIENT_USER" ? "/portal" : "/app");
}

export async function signup(_: AuthState, form: FormData): Promise<AuthState> {
  if (!signupOpen()) return { error: "Sign-up is by invitation only" };
  const keep = { consultancy: String(form.get("consultancy") ?? ""), name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "") };
  const parsed = signupSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again", values: keep };
  const { consultancy, name, email, password } = parsed.data;
  const weak = checkPassword(password, email);
  if (weak) return { error: weak, values: keep };
  if (await db.user.findUnique({ where: { email } })) return { error: "An account with this email already exists", values: keep };

  const user = await db.consultancy.create({
    data: { name: consultancy, users: { create: { name, email, passwordHash: await bcrypt.hash(password, 11), role: "ADMIN" } } },
    include: { users: true },
  });
  await createSession(user.users[0]!.id);
  redirect("/app");
}

export async function signOut(): Promise<void> {
  await destroySession();
  redirect("/login");
}
