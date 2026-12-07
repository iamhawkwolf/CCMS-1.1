"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import type { FormState } from "@/components/action-form";
import { isSavedScope, savedHref, SCOPE_PATH } from "@/lib/search/rules";
import { deleteFilter, saveFilter } from "@/lib/search/service";
import { redirect } from "next/navigation";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

/** Saves the filters the list is open with, under a name. */
export async function saveFilterAction(scope: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  if (!isSavedScope(scope)) return { error: "That list cannot keep saved views" };
  const res = await saveFilter(db, ctx, scope, str(form, "name"), str(form, "query"));
  if (!res.ok) return { error: res.error };
  revalidatePath(SCOPE_PATH[scope]);
  return { ok: "Saved. It is in the list of views above." };
}

export async function deleteFilterAction(scope: string, id: string, _form?: FormData): Promise<void> {
  const ctx = await requireStaff();
  await deleteFilter(db, ctx, id);
  if (isSavedScope(scope)) { revalidatePath(SCOPE_PATH[scope]); redirect(savedHref(scope, "")); }
}
