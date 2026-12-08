"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/context";
import type { FormState } from "@/components/action-form";
import { parseDateInput } from "@/lib/hr/dates";
import { cancelApproval, markUploadSeen, requestApproval } from "@/lib/portal/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

export async function requestApprovalAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const clientId = str(form, "clientId");
  const linked = str(form, "linked"); // "INVOICE:<id>" or empty
  const [linkedType, linkedId] = linked.includes(":") ? linked.split(":") : [null, null];
  const res = await requestApproval(db, ctx, clientId, { kind: str(form, "kind"), title: str(form, "title"), details: str(form, "details"), dueOn: parseDateInput(str(form, "dueOn")), linkedType, linkedId });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "approval.request", "Approval", res.id, { kind: str(form, "kind") });
  revalidatePath("/app/portal");
  return { ok: "Sent. The client's users have been told." };
}

export async function cancelApprovalAction(id: string, _form?: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await cancelApproval(db, ctx, id);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "approval.cancel", "Approval", id);
  revalidatePath("/app/portal");
}

export async function seenAction(id: string, _form?: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await markUploadSeen(db, ctx, id);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "portal.upload.seen", "ClientUpload", id);
  revalidatePath("/app/portal/uploads");
}
