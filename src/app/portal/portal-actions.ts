"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireClientUser } from "@/lib/auth/context";
import type { FormState } from "@/components/action-form";
import { MAX_FILE_BYTES } from "@/lib/portal/rules";
import { decideApproval, savePrefs, submitUpload } from "@/lib/portal/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

export async function uploadAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireClientUser();
  const file = form.get("file");
  let bytes: Uint8Array | null = null, name = "";
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_FILE_BYTES) return { error: "The file is over 4 MB. Send a smaller one, or split it" };
    bytes = new Uint8Array(await file.arrayBuffer()); name = file.name;
  }
  const res = await submitUpload(db, ctx, { title: str(form, "title"), category: str(form, "category"), note: str(form, "note"), name, bytes });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "portal.upload", "ClientUpload", res.id);
  revalidatePath("/portal/uploads");
  return { ok: "Sent. Your consultant has been told." };
}

export async function decideAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireClientUser();
  const res = await decideApproval(db, ctx, id, str(form, "decision"), str(form, "comment"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "portal.approval", "Approval", id, { decision: str(form, "decision") });
  revalidatePath("/portal/approvals");
  revalidatePath("/portal");
  return { ok: "Thank you. Your answer has been sent." };
}

export async function prefsAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireClientUser();
  const hour = (k: string): number | null => { const v = str(form, k); return v === "" ? null : Number(v); };
  const res = await savePrefs(db, ctx.userId, { emailOn: form.get("emailOn") === "on", whatsappOn: form.get("whatsappOn") === "on", inAppOn: form.get("inAppOn") === "on", quietStart: hour("quietStart"), quietEnd: hour("quietEnd"), mutedTemplates: form.getAll("muted").map(String) });
  if (!res.ok) return { error: res.error };
  revalidatePath("/portal/settings");
  return { ok: "Saved." };
}
