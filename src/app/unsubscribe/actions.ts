"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { readUnsubToken } from "@/lib/notifications/optout";

export async function unsubscribeAction(form: FormData): Promise<void> {
  const t = String(form.get("t") ?? "");
  const email = readUnsubToken(t);
  if (!email) redirect("/unsubscribe");
  await db.emailOptOut.upsert({ where: { email }, create: { email, reason: "Used the unsubscribe link" }, update: {} });
  redirect("/unsubscribe?done=1");
}
