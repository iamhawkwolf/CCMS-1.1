"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/action-form";
import { parseRequisitionForm } from "@/lib/requisition/rules";
import { detailsToData } from "@/lib/services/requisition-admin";
import { istToday } from "@/lib/time";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { addProfileComment, reviewAsClient } from "@/lib/services/client-review";
import { checkClientReview, checkThreadComment } from "@/lib/requisition/review";
import { checkFeedback, parseDetails, readSlots } from "@/lib/interview/rules";
import { offerSlots, submitFeedback } from "@/lib/services/interview";
import { clientDecision } from "@/lib/services/offer";
import { notifyTeam } from "@/lib/services/team-notify";
import { recordEvent } from "@/lib/services/requisition-admin";

export async function raiseRequisition(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireClientUser();
  if (!(await isFeatureOn("client_portal", ctx.consultancyId, ctx.plan, ctx.clientId)) || !(await isFeatureOn("requisition_tracker", ctx.consultancyId, ctx.plan, ctx.clientId))) redirect("/portal");
  const raw = { ...Object.fromEntries(form), source: "PORTAL" };
  const details = parseRequisitionForm(raw, { allowedSources: ["PORTAL"] });
  if (!details.ok) return { error: details.error };
  if (details.value.deadline && new Date(details.value.deadline).getTime() < istToday(new Date()).getTime()) return { error: "The needed-by date is in the past. Pick today or a later date." };
  const req = await db.requisition.create({ data: { ...detailsToData(details.value), consultancyId: ctx.consultancyId, clientId: ctx.clientId, source: "PORTAL", createdById: ctx.userId } });
  await recordEvent(db, req.id, "CREATED", ctx.userId, { data: { source: "PORTAL" } });
  await notifyTeam(ctx.consultancyId, ctx.plan, ctx.clientId, "requisition_raised", { title: req.title, openings: req.openings });
  revalidatePath("/portal");
  return { ok: `Sent: "${req.title}". ${ctx.consultancyName} has been told and will start sourcing. You will see candidates here as soon as they are shared with you.` };
}

async function portalGuard() {
  const ctx = await requireClientUser();
  if (!(await isFeatureOn("client_portal", ctx.consultancyId, ctx.plan, ctx.clientId))) redirect("/portal");
  return ctx;
}

const here = (requisitionId: string, q: string): never => redirect(`/portal/requisitions/${requisitionId}?${q}`);

/** One candidate: shortlist, reject (with a reason) or ask for an interview. */
export async function reviewProfile(requisitionId: string, profileId: string, form: FormData): Promise<void> {
  const ctx = await portalGuard();
  const checked = checkClientReview({ to: String(form.get("to") ?? ""), reason: String(form.get("reason") ?? "") || null, comment: String(form.get("comment") ?? "") || null });
  if (!checked.ok) return here(requisitionId, `profile=${encodeURIComponent(profileId)}&error=${encodeURIComponent(checked.error)}`);
  const res = await reviewAsClient({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: ctx.clientId, requisitionId, profileIds: [profileId], review: checked.value, actorId: ctx.userId });
  revalidatePath(`/portal/requisitions/${requisitionId}`);
  here(requisitionId, `profile=${encodeURIComponent(profileId)}&${res.ok ? "done=1" : `error=${encodeURIComponent(res.error)}`}`);
}

/** T9.3: several candidates at once. Interview requests are one by one, since each needs its own arrangements. */
export async function bulkReview(requisitionId: string, form: FormData): Promise<void> {
  const ctx = await portalGuard();
  const to = String(form.get("to") ?? "");
  const ids = form.getAll("id").map(String).slice(0, 50);
  if (to !== "SHORTLISTED" && to !== "REJECTED") return here(requisitionId, `error=${encodeURIComponent("Choose shortlist or reject.")}`);
  if (ids.length === 0) return here(requisitionId, `error=${encodeURIComponent("Tick the candidates first.")}`);
  const checked = checkClientReview({ to, reason: String(form.get("reason") ?? "") || null, comment: String(form.get("comment") ?? "") || null });
  if (!checked.ok) return here(requisitionId, `error=${encodeURIComponent(checked.error)}`);
  const res = await reviewAsClient({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: ctx.clientId, requisitionId, profileIds: ids, review: checked.value, actorId: ctx.userId });
  revalidatePath(`/portal/requisitions/${requisitionId}`);
  if (!res.ok) return here(requisitionId, `error=${encodeURIComponent(res.error)}`);
  here(requisitionId, `notice=${encodeURIComponent(`${res.done} candidate${res.done === 1 ? "" : "s"} updated.${res.failed.length ? ` Not changed: ${res.failed.join("; ")}` : ""}`.slice(0, 400))}`);
}

/** T9.8: a comment on one candidate that the consultancy's staff can read. */
export async function addClientComment(requisitionId: string, profileId: string, form: FormData): Promise<void> {
  const ctx = await portalGuard();
  const body = checkThreadComment(String(form.get("body") ?? ""));
  if (!body.ok) return here(requisitionId, `profile=${encodeURIComponent(profileId)}&error=${encodeURIComponent(body.error)}`);
  const res = await addProfileComment({ consultancyId: ctx.consultancyId, plan: ctx.plan, profileId, requisitionId, clientId: ctx.clientId, side: "CLIENT", internal: false, authorId: ctx.userId, authorName: ctx.name, body: body.value });
  revalidatePath(`/portal/requisitions/${requisitionId}`);
  here(requisitionId, `profile=${encodeURIComponent(profileId)}${res.ok ? "" : `&error=${encodeURIComponent(res.error)}`}`);
}

/** T10.2: the client offers times that suit their panel; the consultant sends the candidate the booking link. */
export async function offerTimesAsClient(requisitionId: string, profileId: string, form: FormData): Promise<void> {
  const ctx = await portalGuard();
  const raw = Object.fromEntries(form);
  const d = parseDetails(raw);
  if (!d.ok) return here(requisitionId, `profile=${encodeURIComponent(profileId)}&error=${encodeURIComponent(d.error)}`);
  const s = readSlots(raw, new Date());
  if (!s.ok) return here(requisitionId, `profile=${encodeURIComponent(profileId)}&error=${encodeURIComponent(s.error)}`);
  // The profile must be on this requisition (and the requisition this client's), not just belong to this client.
  const onIt = await db.profile.findFirst({ where: { id: profileId, requisitionId, requisition: { clientId: ctx.clientId, consultancyId: ctx.consultancyId } }, select: { id: true } });
  if (!onIt) return here(requisitionId, `error=${encodeURIComponent("That candidate was not found.")}`);
  const res = await offerSlots({ consultancyId: ctx.consultancyId, plan: ctx.plan, userId: ctx.userId, name: ctx.name }, profileId, d.value, s.value, { clientId: ctx.clientId, send: false });
  revalidatePath(`/portal/requisitions/${requisitionId}`);
  here(requisitionId, `profile=${encodeURIComponent(profileId)}&${res.ok ? "notice=" + encodeURIComponent("Thank you. Your consultant will send these times to the candidate.") : "error=" + encodeURIComponent(res.error)}`);
}

/** T10.6: the client's feedback on a round. A rejection or an offer recommendation moves the candidate. */
export async function interviewFeedbackAsClient(requisitionId: string, profileId: string, interviewId: string, form: FormData): Promise<void> {
  const ctx = await portalGuard();
  const f = checkFeedback(Object.fromEntries(form));
  if (!f.ok) return here(requisitionId, `profile=${encodeURIComponent(profileId)}&error=${encodeURIComponent(f.error)}`);
  const iv = await db.interview.findFirst({ where: { id: interviewId, profileId, profile: { requisitionId, requisition: { clientId: ctx.clientId, consultancyId: ctx.consultancyId } } }, select: { id: true } });
  if (!iv) return here(requisitionId, `error=${encodeURIComponent("That interview was not found.")}`);
  const res = await submitFeedback({ consultancyId: ctx.consultancyId, plan: ctx.plan, userId: ctx.userId, name: ctx.name }, interviewId, f.value, "CLIENT", ctx.clientId);
  revalidatePath(`/portal/requisitions/${requisitionId}`);
  here(requisitionId, `profile=${encodeURIComponent(profileId)}&${res.ok ? "done=1" : "error=" + encodeURIComponent(res.error)}`);
}

/** T11.2: the client approves an offer, or asks for changes, before the candidate sees it. */
export async function decideOffer(requisitionId: string, profileId: string, offerId: string, form: FormData): Promise<void> {
  const ctx = await portalGuard();
  const decision = String(form.get("decision") ?? "");
  if (decision !== "approve" && decision !== "changes") return here(requisitionId, `profile=${encodeURIComponent(profileId)}&error=${encodeURIComponent("Choose approve or ask for changes.")}`);
  const onIt = await db.offer.findFirst({ where: { id: offerId, profileId, profile: { requisitionId, requisition: { clientId: ctx.clientId, consultancyId: ctx.consultancyId } } }, select: { id: true } });
  if (!onIt) return here(requisitionId, `error=${encodeURIComponent("That offer was not found.")}`);
  const res = await clientDecision({ consultancyId: ctx.consultancyId, plan: ctx.plan, userId: ctx.userId, name: ctx.name }, ctx.clientId, offerId, decision, String(form.get("note") ?? "") || null);
  revalidatePath(`/portal/requisitions/${requisitionId}`);
  here(requisitionId, `profile=${encodeURIComponent(profileId)}&${res.ok ? "done=1" : "error=" + encodeURIComponent(res.error)}`);
}
