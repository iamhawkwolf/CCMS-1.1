"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getClientFor, requireAdmin } from "@/lib/auth/context";
import { getFeature, planIncludes } from "@/lib/features/registry";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { describeOutcome, sendEmail } from "@/lib/email/send";

/**
 * Sets one switch. scope is "ACCOUNT" or a clientId. value is "on", "off", or "inherit" (client scope only: remove the override).
 * Turning a feature off never deletes data; it only changes what resolveFeature returns.
 */
export async function setFeature(form: FormData): Promise<void> {
  const ctx = await requireAdmin();
  const key = String(form.get("key") ?? "");
  const scope = String(form.get("scope") ?? "ACCOUNT");
  const value = String(form.get("value") ?? "");

  const def = getFeature(key);
  if (!def || !planIncludes(ctx.plan, def.minPlan)) return;

  let clientId: string | null = null;
  if (scope !== "ACCOUNT") {
    const client = await getClientFor(ctx, scope);
    if (!client) return;
    clientId = client.id;
  }

  const existing = await db.featureSetting.findUnique({ where: { consultancyId_scope_key: { consultancyId: ctx.consultancyId, scope, key } } });

  if (value === "inherit") {
    if (existing && clientId) {
      await db.featureSetting.delete({ where: { id: existing.id } });
      await db.featureChangeLog.create({ data: { consultancyId: ctx.consultancyId, clientId, key, oldValue: existing.enabled, newValue: existing.enabled, changedById: ctx.userId } });
    }
  } else if (value === "on" || value === "off") {
    const enabled = value === "on";
    if (existing?.enabled === enabled) return;
    await db.featureSetting.upsert({
      where: { consultancyId_scope_key: { consultancyId: ctx.consultancyId, scope, key } },
      create: { consultancyId: ctx.consultancyId, scope, clientId, key, enabled },
      update: { enabled },
    });
    await db.featureChangeLog.create({ data: { consultancyId: ctx.consultancyId, clientId, key, oldValue: existing?.enabled ?? null, newValue: enabled, changedById: ctx.userId } });
  } else {
    return;
  }

  await audit(ctx.consultancyId, ctx.userId, "feature.set", "FeatureSetting", undefined, { key, scope, value });
  revalidatePath("/app", "layout");
}

/** Sends a short test message to the admin's own address, to prove the email settings work. */
export async function sendTestEmail(): Promise<void> {
  const ctx = await requireAdmin();
  const out = await sendEmail({ consultancyId: ctx.consultancyId, to: ctx.email, content: { kind: "test", name: ctx.name } });
  await audit(ctx.consultancyId, ctx.userId, "email.test", "EmailLog", undefined, { status: out.status });
  revalidatePath("/app/settings");
  redirect(`/app/settings?mail=${encodeURIComponent(describeOutcome(out))}&mailOk=${out.ok && out.status === "SENT" ? 1 : 0}#email`);
}
