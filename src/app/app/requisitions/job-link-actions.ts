"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCan, type Ctx } from "@/lib/auth/context";
import { loadSettings } from "@/lib/features/server";
import { resolveFeature } from "@/lib/features/resolve";
import { emailBaseUrl } from "@/lib/email/base-url";
import { loadRequisitionFor } from "@/lib/services/requisition-admin";
import { createJobLink, regenerateJobLink, sendJobLink, turnOffJobLink, updateJobLinkSettings, type LinkSettings } from "@/lib/services/job-link";
import { parseFieldChoice } from "@/lib/joblink/rules";
import { phoneKey } from "@/lib/requisition/stages";

const back = (id: string, kind: "error" | "notice", msg: string): never => redirect(`/app/requisitions/${id}?${kind}=${encodeURIComponent(msg)}#job-link`);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Everything a job-link action needs: a staff member who may manage requisitions, a requisition at one of their clients, and the switch on. */
async function guard(requisitionId: string) {
  const ctx: Ctx = await requireCan("requisitions.manage");
  const req = await loadRequisitionFor(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  const s = await loadSettings(ctx.consultancyId, req.clientId);
  if (!resolveFeature("job_links", ctx.plan, s.account, s.client).enabled) return back(requisitionId, "error", "Job links are switched off for this client.");
  return { ctx, req };
}

const settingsFrom = (form: FormData): LinkSettings => ({ fields: parseFieldChoice(form.getAll("field")), showClient: form.get("showClient") === "yes", days: String(form.get("days") ?? "") });

export async function makeJobLink(requisitionId: string, form: FormData): Promise<void> {
  const { ctx, req } = await guard(requisitionId);
  const res = await createJobLink(ctx, req, settingsFrom(form));
  if (!res.ok) return back(requisitionId, "error", res.error);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, "notice", "The job link is ready. Copy it below, or send it from the same card.");
}

export async function changeJobLink(requisitionId: string, linkId: string, form: FormData): Promise<void> {
  const { ctx, req } = await guard(requisitionId);
  const ok = await updateJobLinkSettings(ctx, req, linkId, settingsFrom(form));
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, ok ? "notice" : "error", ok ? "Saved. The link itself has not changed." : "That link is not on any more.");
}

export async function regenerateLink(requisitionId: string): Promise<void> {
  const { ctx, req } = await guard(requisitionId);
  const res = await regenerateJobLink(ctx, req);
  if (!res.ok) return back(requisitionId, "error", res.error);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, "notice", "A new link was made. The old one no longer works, so anyone you sent it to needs the new one.");
}

export async function turnOffLink(requisitionId: string, linkId: string): Promise<void> {
  const { ctx, req } = await guard(requisitionId);
  const ok = await turnOffJobLink(ctx, req, linkId);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, ok ? "notice" : "error", ok ? "The job link is off. Anyone who opens it sees that the page is not available." : "That link was already off.");
}

export async function sendLink(requisitionId: string, linkId: string, form: FormData): Promise<void> {
  const { ctx, req } = await guard(requisitionId);
  const phone = String(form.get("phone") ?? "").trim();
  const email = String(form.get("email") ?? "").trim();
  if (phone && !phoneKey(phone)) return back(requisitionId, "error", "The phone number needs at least 10 digits.");
  if (email && !EMAIL.test(email)) return back(requisitionId, "error", "The email address does not look right.");
  const res = await sendJobLink(ctx, req, linkId, { phone: phone || null, email: email || null }, await emailBaseUrl());
  if (!res.ok) return back(requisitionId, "error", res.error);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, res.problems.length ? "error" : "notice", `${res.queued} message${res.queued === 1 ? "" : "s"} queued. ${res.problems.join(" ")}`.trim());
}
