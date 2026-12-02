"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import type { FormState } from "@/components/action-form";
import { blockedMs, clientIp, hit } from "@/lib/auth/limits";
import { lockMessage } from "@/lib/auth/ratelimit";
import { requestViaLink, withdrawViaLink } from "@/lib/hr/leave-service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

/** An employee asks for leave from their own link. Limited per address so a link cannot be used to flood the queue. */
export async function requestLeaveAction(token: string, _: FormState, form: FormData): Promise<FormState> {
  const ip = (await clientIp()) ?? "unknown";
  const wait = await blockedMs([`publicLink:${ip}`]);
  if (wait > 0) return { error: lockMessage(wait) };
  await hit("publicLink", ip);
  const res = await requestViaLink(db, token, { leaveTypeId: str(form, "leaveTypeId"), from: str(form, "from"), to: str(form, "to"), half: str(form, "half"), reason: str(form, "reason") });
  if (!res.ok) return { error: res.error };
  revalidatePath(`/l/${token}`);
  return { ok: `Sent: ${res.days} day${res.days === 1 ? "" : "s"}. Your HR contact will decide, and you will be told.` };
}

export async function withdrawLeaveAction(token: string, requestId: string): Promise<void> {
  const ip = (await clientIp()) ?? "unknown";
  if ((await blockedMs([`publicLink:${ip}`])) > 0) return;
  await hit("publicLink", ip);
  await withdrawViaLink(db, token, requestId);
  revalidatePath(`/l/${token}`);
}
