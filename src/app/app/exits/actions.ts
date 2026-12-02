"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/action-form";
import { isFeatureOn } from "@/lib/features/server";
import { moduleOn } from "@/lib/hr/gate";
import { addItem, removeItem, setItemDone } from "@/lib/hr/onboarding-service";
import { approveFnf, completeExit, makeLetter, reopenFnf, saveFnf, saveInterview, startExit, updateExit, withdrawExit } from "@/lib/hr/exit-service";
import { employeeFor } from "@/lib/hr/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");
const raw = (f: FormData): Record<string, string> => Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

async function gate(employeeId?: string) {
  const ctx = await requireCan("employees.manage");
  const e = employeeId ? await employeeFor(db, ctx, employeeId) : null;
  if (!(await moduleOn(ctx, "exit", e?.clientId))) throw new Error("Exit and full and final is switched off");
  return { ctx, e };
}

const refresh = (employeeId: string) => {
  revalidatePath("/app/exits");
  revalidatePath(`/app/employees/${employeeId}`);
  revalidatePath(`/app/employees/${employeeId}/exit`);
  revalidatePath(`/app/employees/${employeeId}/exit/fnf`);
};

export async function startExitAction(employeeId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const id = employeeId ?? str(form, "employeeId");
  if (!id) return { error: "Choose the employee" };
  const { ctx } = await gate(id);
  const res = await startExit(db, ctx, id, raw(form) as Parameters<typeof startExit>[3]);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "exit.start", "ExitCase", res.id, { employeeId: id, kind: str(form, "kind") });
  refresh(id);
  redirect(`/app/employees/${id}/exit`);
}

export async function updateExitAction(exitId: string, employeeId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const res = await updateExit(db, ctx, exitId, raw(form) as Parameters<typeof updateExit>[3]);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "exit.update", "ExitCase", exitId);
  refresh(employeeId);
  return { ok: "Saved." };
}

export async function withdrawExitAction(exitId: string, employeeId: string): Promise<void> {
  const { ctx } = await gate(employeeId);
  const res = await withdrawExit(db, ctx, exitId);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "exit.withdraw", "ExitCase", exitId); refresh(employeeId); }
}

export async function toggleExitItemAction(itemId: string, employeeId: string, done: boolean): Promise<void> {
  const { ctx } = await gate(employeeId);
  const res = await setItemDone(db, ctx, itemId, done);
  if (res.ok) refresh(employeeId);
}

export async function addExitItemAction(employeeId: string, scope: "EXIT_HANDOVER" | "EXIT_ASSET", _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const res = await addItem(db, ctx, employeeId, scope, { category: scope === "EXIT_ASSET" ? "ASSET" : str(form, "category") || "HANDOVER", title: str(form, "title"), owner: str(form, "owner"), dueOn: str(form, "dueOn") });
  if (!res.ok) return { error: res.error };
  refresh(employeeId);
  return { ok: "Added." };
}

export async function removeExitItemAction(itemId: string, employeeId: string): Promise<void> {
  const { ctx } = await gate(employeeId);
  const res = await removeItem(db, ctx, itemId);
  if (res.ok) refresh(employeeId);
}

export async function saveInterviewAction(exitId: string, employeeId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const res = await saveInterview(db, ctx, exitId, raw(form));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "exit.interview", "ExitCase", exitId);
  refresh(employeeId);
  return { ok: "Saved." };
}

// ── Full and final ───────────────────────────────────────────────────────────

export async function saveFnfAction(exitId: string, employeeId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const res = await saveFnf(db, ctx, exitId, raw(form));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "exit.fnf_save", "ExitCase", exitId);
  refresh(employeeId);
  return { ok: "Saved. The figures below are worked out again from what you entered." };
}

export async function approveFnfAction(exitId: string, employeeId: string): Promise<void> {
  const { ctx } = await gate(employeeId);
  const res = await approveFnf(db, ctx, exitId);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "exit.fnf_approve", "ExitCase", exitId); refresh(employeeId); }
}

export async function reopenFnfAction(exitId: string, employeeId: string): Promise<void> {
  const { ctx } = await gate(employeeId);
  const res = await reopenFnf(db, ctx, exitId);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "exit.fnf_reopen", "ExitCase", exitId); refresh(employeeId); }
}

// ── Letters and completing ───────────────────────────────────────────────────

export async function makeLetterAction(exitId: string, employeeId: string, kind: "RELIEVING" | "EXPERIENCE", _: FormState, form: FormData): Promise<FormState> {
  const { ctx, e } = await gate(employeeId);
  const toVault = e ? await isFeatureOn("document_vault", ctx.consultancyId, ctx.plan, e.clientId) : false;
  const res = await makeLetter(db, ctx, exitId, kind, str(form, "refNo"), toVault);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "exit.letter", "ExitCase", exitId, { kind });
  refresh(employeeId);
  return { ok: `Made. Open it under Documents, or from the list below.` };
}

export async function completeExitAction(exitId: string, employeeId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const res = await completeExit(db, ctx, exitId, form.get("withoutFnf") === "on");
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "exit.complete", "ExitCase", exitId, { employeeId });
  refresh(employeeId);
  revalidatePath("/app/employees");
  return { ok: "The exit is complete. The person is archived; their documents and records are kept." };
}
