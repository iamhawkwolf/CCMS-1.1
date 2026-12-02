"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireCan, type Ctx } from "@/lib/auth/context";
import { cancelInterview, loadInterview, markNoShow, offerSlots, rescheduleInterview, scheduleInterview, sendBookingLink, submitFeedback, type Actor } from "@/lib/services/interview";
import { loadRequisitionFor } from "@/lib/services/requisition-admin";
import { checkFeedback, checkReason, parseDetails, parseWhen, readSlots } from "@/lib/interview/rules";

const actor = (ctx: Ctx): Actor => ({ consultancyId: ctx.consultancyId, plan: ctx.plan, userId: ctx.userId, name: ctx.name });
const back = (requisitionId: string, kind: "error" | "notice", msg: string): never => redirect(`/app/requisitions/${requisitionId}?${kind}=${encodeURIComponent(msg)}`);

/** The requisition must be one the person may work on; the interview must be on it. A forged id from elsewhere finds nothing. */
async function guard(requisitionId: string, interviewId?: string, profileId?: string) {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadRequisitionFor(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  // A candidate must be on THIS requisition, not merely in this consultancy.
  if (profileId && !(await db.profile.findFirst({ where: { id: profileId, requisitionId }, select: { id: true } }))) return back(requisitionId, "error", "That candidate was not found.");
  if (interviewId) {
    const i = await loadInterview(ctx.consultancyId, interviewId);
    if (!i || i.profile.requisition.id !== requisitionId) return back(requisitionId, "error", "That interview was not found.");
  }
  return ctx;
}

export async function scheduleInterviewAction(requisitionId: string, profileId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, undefined, profileId);
  const raw = Object.fromEntries(form);
  const d = parseDetails(raw);
  if (!d.ok) return back(requisitionId, "error", d.error);
  const w = parseWhen(raw, new Date());
  if (!w.ok) return back(requisitionId, "error", w.error);
  const res = await scheduleInterview(actor(ctx), profileId, { ...d.value, scheduledAt: w.value }, form.get("send") === "yes");
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, res.ok ? "notice" : "error", res.ok ? "Interview scheduled." : res.error);
}

export async function offerSlotsAction(requisitionId: string, profileId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, undefined, profileId);
  const raw = Object.fromEntries(form);
  const d = parseDetails(raw);
  if (!d.ok) return back(requisitionId, "error", d.error);
  const s = readSlots(raw, new Date());
  if (!s.ok) return back(requisitionId, "error", s.error);
  const res = await offerSlots(actor(ctx), profileId, d.value, s.value, { send: form.get("send") === "yes" });
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, res.ok ? "notice" : "error", res.ok ? "Times offered. The candidate picks one from the booking link." : res.error);
}

export async function rescheduleAction(requisitionId: string, interviewId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, interviewId);
  const w = parseWhen(Object.fromEntries(form), new Date());
  if (!w.ok) return back(requisitionId, "error", w.error);
  const why = checkReason(String(form.get("reason") ?? ""), "being moved");
  if (!why.ok) return back(requisitionId, "error", why.error);
  const res = await rescheduleInterview(actor(ctx), interviewId, w.value, why.value);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, res.ok ? "notice" : "error", res.ok ? "Moved. The candidate and the panel have been told." : res.error);
}

export async function cancelAction(requisitionId: string, interviewId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, interviewId);
  const why = checkReason(String(form.get("reason") ?? ""), "cancelled");
  if (!why.ok) return back(requisitionId, "error", why.error);
  const res = await cancelInterview(actor(ctx), interviewId, why.value);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, res.ok ? "notice" : "error", res.ok ? "Cancelled. The candidate and the panel have been told." : res.error);
}

export async function noShowAction(requisitionId: string, interviewId: string, who: "candidate" | "panel"): Promise<void> {
  const ctx = await guard(requisitionId, interviewId);
  const res = await markNoShow(actor(ctx), interviewId, who === "panel" ? "panel" : "candidate");
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, res.ok ? "notice" : "error", res.ok ? "Recorded as a no-show." : res.error);
}

export async function sendLinkAction(requisitionId: string, interviewId: string): Promise<void> {
  const ctx = await guard(requisitionId, interviewId);
  const res = await sendBookingLink(actor(ctx), interviewId);
  back(requisitionId, res.ok ? "notice" : "error", res.ok ? "The booking link was sent to the candidate." : res.error);
}

/** The consultant records feedback the client gave by phone or in person. */
export async function staffFeedbackAction(requisitionId: string, interviewId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, interviewId);
  const f = checkFeedback(Object.fromEntries(form));
  if (!f.ok) return back(requisitionId, "error", f.error);
  const res = await submitFeedback(actor(ctx), interviewId, f.value, "STAFF");
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, res.ok ? "notice" : "error", res.ok ? "Feedback saved." : res.error);
}
