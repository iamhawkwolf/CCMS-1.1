"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "@/lib/flash";
import { db } from "@/lib/db";
import { requireCan, type Ctx } from "@/lib/auth/context";
import { todayIso } from "@/lib/docs/service";
import { checkOutcome, parseOfferForm } from "@/lib/offer/rules";
import { loadRequisitionFor } from "@/lib/services/requisition-admin";
import { createPlacementInvoice } from "@/lib/services/placement";
import { confirmJoining, createOffer, generateLetter, loadOffer, markDidNotJoin, markJoined, recordAcceptance, recordEarlyExit, sendToCandidate, sendWithoutApproval, submitForApproval, updateOffer, withdrawOffer, type Actor } from "@/lib/services/offer";

const actor = (ctx: Ctx): Actor => ({ consultancyId: ctx.consultancyId, plan: ctx.plan, userId: ctx.userId, name: ctx.name });
const back = (requisitionId: string, kind: "error" | "notice", msg: string): never => redirect(`/app/requisitions/${requisitionId}?${kind}=${encodeURIComponent(msg)}`);
const day = (v: FormDataEntryValue | null): Date | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v) ? new Date(`${v}T00:00:00Z`) : null);

/** The requisition must be one the person may work on, and the profile or offer must be on THAT requisition. */
async function guard(requisitionId: string, o: { profileId?: string; offerId?: string } = {}) {
  const ctx = await requireCan("requisitions.manage");
  if (!(await loadRequisitionFor(ctx, requisitionId))) redirect("/app/requisitions");
  if (o.profileId && !(await db.profile.findFirst({ where: { id: o.profileId, requisitionId }, select: { id: true } }))) return back(requisitionId, "error", "That candidate was not found.");
  if (o.offerId) {
    const offer = await loadOffer(ctx.consultancyId, o.offerId);
    if (!offer || offer.profile.requisition.id !== requisitionId) return back(requisitionId, "error", "That offer was not found.");
  }
  return ctx;
}
const done = (requisitionId: string, res: { ok: boolean; error?: string }, ok: string): never => {
  revalidatePath(`/app/requisitions/${requisitionId}`);
  return back(requisitionId, res.ok ? "notice" : "error", res.ok ? ok : (res as { error: string }).error);
};

export async function createOfferAction(requisitionId: string, profileId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, { profileId });
  const d = parseOfferForm(Object.fromEntries(form), todayIso());
  if (!d.ok) return back(requisitionId, "error", d.error);
  done(requisitionId, await createOffer(actor(ctx), profileId, d.value), "Offer drafted. Make the letter, then send it to the candidate, or to the client to approve first.");
}

export async function updateOfferAction(requisitionId: string, offerId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  const d = parseOfferForm(Object.fromEntries(form), todayIso());
  if (!d.ok) return back(requisitionId, "error", d.error);
  done(requisitionId, await updateOffer(actor(ctx), offerId, d.value), "Saved. Make the letter again so it matches.");
}

export async function letterAction(requisitionId: string, offerId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("documents.create");
  await guard(requisitionId, { offerId });
  done(requisitionId, await generateLetter(ctx, offerId, String(form.get("templateId") ?? "")), "The offer letter is ready.");
}

export async function submitApprovalAction(requisitionId: string, offerId: string): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  done(requisitionId, await submitForApproval(actor(ctx), offerId), "Sent to the client for approval.");
}

export async function sendDirectAction(requisitionId: string, offerId: string): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  done(requisitionId, await sendWithoutApproval(actor(ctx), offerId), "The offer was sent to the candidate.");
}

export async function sendOfferAction(requisitionId: string, offerId: string): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  done(requisitionId, await sendToCandidate(actor(ctx), offerId), "The offer was sent to the candidate.");
}

export async function recordAcceptanceAction(requisitionId: string, offerId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  done(requisitionId, await recordAcceptance(actor(ctx), offerId, String(form.get("via") ?? "")), "Marked as accepted. Next, record the joining below when they join.");
}

export async function withdrawOfferAction(requisitionId: string, offerId: string): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  done(requisitionId, await withdrawOffer(actor(ctx), offerId), "The offer was withdrawn.");
}

export async function confirmJoiningAction(requisitionId: string, offerId: string): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  done(requisitionId, await confirmJoining(actor(ctx), offerId), "Joining confirmed.");
}

export async function joinedAction(requisitionId: string, offerId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  const when = day(form.get("joinedOn"));
  if (!when) return back(requisitionId, "error", "Enter the date they joined.");
  const res = await markJoined(actor(ctx), offerId, when);
  done(requisitionId, res, res.ok ? `Marked as joined. The opening is filled. ${res.invoiceNote}` : "");
}

export async function didNotJoinAction(requisitionId: string, offerId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  const why = checkOutcome("nojoin", String(form.get("reason") ?? ""));
  if (!why.ok) return back(requisitionId, "error", why.error);
  done(requisitionId, await markDidNotJoin(actor(ctx), offerId, why.value), "Recorded. The opening stays open.");
}

export async function earlyExitAction(requisitionId: string, offerId: string, form: FormData): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  const when = day(form.get("exitOn"));
  if (!when) return back(requisitionId, "error", "Enter the date they left.");
  const why = checkOutcome("left", String(form.get("reason") ?? ""));
  if (!why.ok) return back(requisitionId, "error", why.error);
  const res = await recordEarlyExit(actor(ctx), offerId, when, why.value);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  if (!res.ok) return back(requisitionId, "error", res.error);
  if (res.replacementId) redirect(`/app/requisitions/${res.replacementId}?notice=${encodeURIComponent("They left inside the guarantee, so this free replacement requisition was opened.")}`);
  back(requisitionId, "notice", "Recorded. This was after the guarantee period, so no replacement was opened.");
}

/** T12.2: make the fee invoice by hand, for example after the client's fee terms were set. */
export async function placementInvoiceAction(requisitionId: string, offerId: string): Promise<void> {
  const ctx = await guard(requisitionId, { offerId });
  const res = await createPlacementInvoice({ consultancyId: ctx.consultancyId, plan: ctx.plan, userId: ctx.userId }, offerId);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  if (!res.ok) return back(requisitionId, "error", res.error);
  redirect(`/app/invoices/${res.invoiceId}`);
}
