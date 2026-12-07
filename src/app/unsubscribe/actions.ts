"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { blockedMs, clientIp, hit, keyFor } from "@/lib/auth/limits";
import { readUnsubToken } from "@/lib/notifications/optout";

export async function unsubscribeAction(form: FormData): Promise<void> {
  const ip = (await clientIp()) ?? "unknown";
  if ((await blockedMs([keyFor("publicLink", ip)])) > 0) redirect("/unsubscribe");
  await hit("publicLink", ip);
  const t = String(form.get("t") ?? "");
  const email = readUnsubToken(t);
  if (!email) redirect("/unsubscribe");
  await db.emailOptOut.upsert({ where: { email }, create: { email, reason: "Used the unsubscribe link" }, update: {} });
  redirect("/unsubscribe?done=1");
}
