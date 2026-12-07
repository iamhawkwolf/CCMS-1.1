"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import type { FormState } from "@/components/action-form";
import { blockedMs, clientIp, hit } from "@/lib/auth/limits";
import { lockMessage } from "@/lib/auth/ratelimit";
import { lookupRequest, uploadForRequest } from "@/lib/hr/onboarding-service";
import { recordConsent } from "@/lib/privacy/service";

/** The new joiner's upload. No sign-in: the link is the key. Limited per address so a link cannot be used to flood storage. */
export async function uploadForRequestAction(token: string, itemKey: string, _: FormState, form: FormData): Promise<FormState> {
  const ip = (await clientIp()) ?? "unknown";
  const wait = await blockedMs([`publicLink:${ip}`]);
  if (wait > 0) return { error: lockMessage(wait) };
  await hit("publicLink", ip);
  const f = form.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose a file" };
  const res = await uploadForRequest(db, token, itemKey, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  if (!res.ok) return { error: res.error };
  // Uploading under the consent line shown on the page is the person agreeing to it (T28.2).
  const found = await lookupRequest(db, token, new Date(), false);
  if (found.ok) await recordConsent(db, { consultancyId: found.consultancy.id, kind: "EMPLOYEE", subjectId: found.employee.id, label: found.employee.firstName, purpose: "employment_records", source: "upload_link" }).catch(() => false);
  revalidatePath(`/u/${token}`);
  return { ok: res.complete ? "Received. That was the last one: thank you!" : "Received, thank you." };
}
