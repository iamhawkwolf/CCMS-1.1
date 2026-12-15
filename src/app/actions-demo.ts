"use server";
import { redirect } from "@/lib/flash";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth/session";
import { getCtx } from "@/lib/auth/context";
import { DEMO_LOGINS, DEMO_PUBLIC_PASSWORD, demoModeOn, type DemoRole } from "@/lib/demo/mode";
import type { AuthState } from "@/components/auth-form";
import { demoExists } from "@/lib/demo/seed";
import { resetDemoWithAlerts } from "@/lib/demo/reset";

/** The demo sign-in: the one demo email and password, then a page to pick which kind of user to be. */
export async function demoSignIn(_: AuthState, form: FormData): Promise<AuthState> {
  if (!demoModeOn()) redirect("/login");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (email !== DEMO_LOGINS.admin.email || password !== DEMO_PUBLIC_PASSWORD) return { error: "Email or password is incorrect", values: { email } };
  if (!(await demoExists(db))) await resetDemoWithAlerts().catch(() => undefined);
  const find = () => db.user.findFirst({ where: { email: DEMO_LOGINS.admin.email, active: true, consultancy: { isDemo: true } } });
  let user = await find();
  if (!user) { await resetDemoWithAlerts().catch(() => undefined); user = await find(); }
  if (!user) return { error: "The demo is not ready. Try again in a minute.", values: { email } };
  await createSession(user.id);
  redirect("/demologin/choose");
}

/** Switches to one of the three demo users. Only for someone already signed in to the demo. */
export async function demoLogin(form: FormData): Promise<void> {
  if (!demoModeOn()) redirect("/login");
  const me = await getCtx();
  if (!me?.isDemo) redirect("/demologin");
  const role = String(form.get("as") ?? "") as DemoRole;
  const login = DEMO_LOGINS[role];
  if (!login) redirect("/demologin");

  // First visit to a fresh deployment: build the demo data on the spot.
  if (!(await demoExists(db))) await resetDemoWithAlerts().catch(() => undefined);

  const find = () => db.user.findFirst({ where: { email: login.email, active: true, consultancy: { isDemo: true } } });
  let user = await find();
  // An older demo built before the sign-in addresses changed: rebuild it once.
  if (!user) { await resetDemoWithAlerts().catch(() => undefined); user = await find(); }
  if (!user) redirect("/demologin");
  await createSession(user.id);
  redirect(role === "client" ? "/portal" : "/app");
}

/** Throws the demo data away and rebuilds it. Demo admins only; the signed-in admin lands on the fresh dashboard. */
export async function resetDemoData(): Promise<void> {
  const ctx = await getCtx();
  if (!ctx || ctx.role !== "ADMIN" || !ctx.isDemo) redirect("/app");
  const { adminId } = await resetDemoWithAlerts();
  await createSession(adminId);
  redirect("/app");
}
