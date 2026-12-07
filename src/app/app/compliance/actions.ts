"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { isPlatformOwner } from "@/lib/compliance/platform";
import { addRegistration, removeRegistration, saveOptions, updateRegistration } from "@/lib/compliance/registrations-service";
import { addVersion, editVersion, importStarter, retireVersion } from "@/lib/compliance/rules-service";
import type { FormState } from "@/components/action-form";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

/** The platform owner: an admin named in PLATFORM_ADMIN_EMAILS. Anyone else goes back to the compliance page. */
async function requireOwner() {
  const ctx = await requireStaff();
  if (!isPlatformOwner(ctx)) redirect("/app/compliance/rules");
  return ctx;
}

const refreshAll = () => {
  revalidatePath("/app/compliance", "layout");
  revalidatePath("/app/tasks");
};

// ---- the rule library (platform owner) ---------------------------------------------------------------------------------

function ruleFields(form: FormData) {
  return { kind: str(form, "kind"), code: str(form, "code"), state: str(form, "state"), title: str(form, "title"), effectiveFrom: str(form, "effectiveFrom"), type: str(form, "type"), day: str(form, "day"), month: str(form, "month"), slots: str(form, "slots"), rates: str(form, "rates"), source: str(form, "source"), note: str(form, "note"), verified: form.get("verified") === "on" };
}

const outcome = (r: { affected: number; updated: number }) => `Saved. ${r.affected} client${r.affected === 1 ? " is" : "s are"} affected${r.updated ? `; ${r.updated} filing${r.updated === 1 ? "" : "s"} still to come ${r.updated === 1 ? "was" : "were"} moved` : ""}. Admins have been told.`;

export async function addVersionAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireOwner();
  const res = await addVersion(db, ctx, ruleFields(form));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "compliance.rule_add", "ComplianceRuleDef", res.id);
  refreshAll();
  return { ok: outcome(res) };
}

export async function editVersionAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireOwner();
  const f = ruleFields(form);
  const res = await editVersion(db, ctx, id, { title: f.title, rates: f.rates, source: f.source, note: f.note, verified: f.verified, effectiveFrom: f.effectiveFrom, type: f.type, day: f.day, month: f.month, slots: f.slots });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "compliance.rule_edit", "ComplianceRuleDef", id);
  refreshAll();
  return { ok: res.affected || res.updated ? outcome(res) : "Saved." };
}

export async function retireVersionAction(id: string): Promise<void> {
  const ctx = await requireOwner();
  const res = await retireVersion(db, ctx, id);
  if (!res.ok) redirect(`/app/compliance/rules?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "compliance.rule_retire", "ComplianceRuleDef", id);
  refreshAll();
}

export async function importStarterAction(): Promise<void> {
  const ctx = await requireOwner();
  const res = await importStarter(db, ctx);
  if (!res.ok) redirect(`/app/compliance/rules?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "compliance.rule_import", "ComplianceRuleDef", undefined, { count: res.count });
  refreshAll();
}

// ---- registrations and options (any staff on that client) --------------------------------------------------------------

export async function addRegistrationAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await addRegistration(db, ctx, { clientId: str(form, "clientId"), kind: str(form, "kind"), number: str(form, "number"), issuedOn: str(form, "issuedOn"), expiresOn: str(form, "expiresOn"), note: str(form, "note") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "compliance.licence_add", "ClientRegistration", res.id);
  refreshAll();
  return { ok: "Added. A renewal task has been set up 30 days before it runs out." };
}

export async function updateRegistrationAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await updateRegistration(db, ctx, id, { kind: str(form, "kind"), number: str(form, "number"), issuedOn: str(form, "issuedOn"), expiresOn: str(form, "expiresOn"), note: str(form, "note") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "compliance.licence_edit", "ClientRegistration", id);
  refreshAll();
  return { ok: "Saved." };
}

export async function removeRegistrationAction(id: string): Promise<void> {
  const ctx = await requireStaff();
  const res = await removeRegistration(db, ctx, id);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "compliance.licence_remove", "ClientRegistration", id);
  refreshAll();
}

export async function saveOptionsAction(clientId: string, form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await saveOptions(db, ctx, clientId, { minWage: form.get("minWage") === "on", bonus: form.get("bonus") === "on", gratuity: form.get("gratuity") === "on" });
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "compliance.options", "Client", clientId);
  refreshAll();
}
