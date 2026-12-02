"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import type { FormState } from "@/components/action-form";
import { blockedMs, clientIp, hit } from "@/lib/auth/limits";
import { lockMessage } from "@/lib/auth/ratelimit";
import { acknowledge } from "@/lib/hr/policy-service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

/** The employee confirms they have read the policy. Limited per address, like the other private links. */
export async function acknowledgeAction(token: string, _: FormState, form: FormData): Promise<FormState> {
  const ip = (await clientIp()) ?? "unknown";
  const wait = await blockedMs([`publicLink:${ip}`]);
  if (wait > 0) return { error: lockMessage(wait) };
  await hit("publicLink", ip);
  const res = await acknowledge(db, token, str(form, "name"), form.get("confirm") === "on");
  if (!res.ok) return { error: res.error };
  revalidatePath(`/ack/${token}`);
  return { ok: "Thank you. Your confirmation has been recorded." };
}
