"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getClientFor, requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/action-form";
import { moduleOn } from "@/lib/hr/gate";
import { addHandbookVersion, addPolicyVersion, archivePolicy, closeIssue, createHandbook, createPolicy, fileReport, remindIssue, renewAck, savePosh, sendForAck, unfileReport } from "@/lib/hr/policy-service";
import { baseUrl } from "@/lib/team/url";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");
const raw = (f: FormData): Record<string, string> => Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

async function gate(clientId?: string) {
  const ctx = await requireCan("employees.manage");
  if (clientId && !(await getClientFor(ctx, clientId))) throw new Error("Client not found");
  if (!(await moduleOn(ctx, "policies", clientId))) throw new Error("Policies and handbook is switched off");
  return ctx;
}

const refresh = () => revalidatePath("/app/policies", "layout");

// ── Policies ─────────────────────────────────────────────────────────────────

export async function createPolicyAction(_: FormState, form: FormData): Promise<FormState> {
  const clientId = str(form, "clientId"), templateKey = str(form, "templateKey");
  const ctx = await gate(clientId);
  const res = await createPolicy(db, ctx, clientId, templateKey, raw(form), { effectiveFrom: str(form, "effectiveFrom"), reviewedOn: str(form, "reviewedOn"), note: str(form, "note") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "policy.create", "Policy", res.id, { templateKey, clientId });
  refresh();
  redirect(`/app/policies/${res.id}`);
}

export async function addVersionAction(policyId: string, clientId: string, mode: "details" | "text", _: FormState, form: FormData): Promise<FormState> {
  const ctx = await gate(clientId);
  const res = await addPolicyVersion(db, ctx, policyId, mode, { values: raw(form), body: str(form, "body") }, { effectiveFrom: str(form, "effectiveFrom"), reviewedOn: str(form, "reviewedOn"), note: str(form, "note") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "policy.version", "Policy", policyId, { version: res.version, mode });
  refresh();
  return { ok: `Version ${res.version} saved.` };
}

export async function archivePolicyAction(policyId: string, clientId: string, archive: boolean): Promise<void> {
  const ctx = await gate(clientId);
  const res = await archivePolicy(db, ctx, policyId, archive);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, archive ? "policy.archive" : "policy.restore", "Policy", policyId); refresh(); }
}

// ── Handbooks ────────────────────────────────────────────────────────────────

export async function createHandbookAction(_: FormState, form: FormData): Promise<FormState> {
  const clientId = str(form, "clientId");
  const ctx = await gate(clientId);
  const res = await createHandbook(db, ctx, clientId, { title: str(form, "title"), intro: str(form, "intro"), policyIds: form.getAll("policy").map(String), effectiveFrom: str(form, "effectiveFrom"), note: str(form, "note") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "handbook.create", "Handbook", res.id, { clientId });
  refresh();
  redirect(`/app/policies/handbooks/${res.id}`);
}

export async function addHandbookVersionAction(handbookId: string, clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await gate(clientId);
  const res = await addHandbookVersion(db, ctx, handbookId, { title: str(form, "title"), intro: str(form, "intro"), policyIds: form.getAll("policy").map(String), effectiveFrom: str(form, "effectiveFrom"), note: str(form, "note") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "handbook.version", "Handbook", handbookId, { version: res.version });
  refresh();
  return { ok: `Edition ${res.version} saved.` };
}

// ── Acknowledgements ─────────────────────────────────────────────────────────

export async function sendAckAction(kind: "policy" | "handbook", versionId: string, clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await gate(clientId);
  const res = await sendForAck(db, ctx, { kind, versionId, days: Number(str(form, "days")) || 30, note: str(form, "note"), allowDraft: form.get("allowDraft") === "on" }, await baseUrl());
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "policy.send", kind === "policy" ? "PolicyVersion" : "HandbookVersion", versionId, { total: res.total, sent: res.sent });
  refresh();
  const lines = [`Sent to ${res.sent} of ${res.total} people.`];
  if (res.noContact) lines.push(`${res.noContact} have no phone or email (or messages are off for this client): open the list and make a link for each by hand.`);
  if (res.alreadyDone) lines.push(`${res.alreadyDone} had already acknowledged this version and were left out.`);
  return { ok: lines.join("\n") };
}

export async function remindAction(issueId: string, clientId: string, _: FormState): Promise<FormState> {
  const ctx = await gate(clientId);
  const res = await remindIssue(db, ctx, issueId, await baseUrl());
  if (!res.ok) return { error: res.error };
  refresh();
  return { ok: `Reminded ${res.reminded}. ${res.skipped ? `${res.skipped} left out (reminded within two days, five already sent, or left the company). ` : ""}${res.cannot ? `${res.cannot} could not be reminded: make a new link for them.` : ""}`.trim() };
}

export async function renewAckAction(ackId: string, clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await gate(clientId);
  const base = await baseUrl();
  const res = await renewAck(db, ctx, ackId, base, form.get("send") === "on");
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "policy.link", "PolicyAck", ackId);
  refresh();
  return { ok: `New link: ${res.link}${res.sent ? "\nAlso sent by WhatsApp or email." : ""}\nThe old link no longer works. This address is shown only now.` };
}

export async function closeIssueAction(issueId: string, clientId: string): Promise<void> {
  const ctx = await gate(clientId);
  const res = await closeIssue(db, ctx, issueId);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "policy.close", "PolicyIssue", issueId); refresh(); }
}

// ── POSH ─────────────────────────────────────────────────────────────────────

export async function savePoshAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await gate(clientId);
  const res = await savePosh(db, ctx, clientId, str(form, "members"), str(form, "formedOn"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "posh.committee", "Client", clientId);
  refresh();
  return { ok: "Committee saved." };
}

export async function fileReportAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await gate(clientId);
  const res = await fileReport(db, ctx, clientId, str(form, "year"), str(form, "filedOn"), str(form, "note"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "posh.report", "Client", clientId, { year: str(form, "year") });
  refresh();
  return { ok: "Recorded." };
}

export async function unfileReportAction(clientId: string, year: number): Promise<void> {
  const ctx = await gate(clientId);
  const res = await unfileReport(db, ctx, clientId, year);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "posh.report_remove", "Client", clientId, { year }); refresh(); }
}
