"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { createPack, revokePack } from "@/lib/services/share-pack";
import { loadRequisitionFor } from "@/lib/services/requisition-admin";
import { STATUS_LABEL } from "@/lib/requisition/rules";

const back = (id: string, kind: "error" | "notice", msg: string): never => redirect(`/app/requisitions/${id}?${kind}=${encodeURIComponent(msg)}`);

/** T8.4: create a pack of the reviewed sheets and, if asked, send the link to the client's contacts by email and WhatsApp. */
export async function sharePack(requisitionId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadRequisitionFor(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  const fail = (m: string): never => redirect(`/app/requisitions/${requisitionId}/share?${form.getAll("p").map((p) => `p=${encodeURIComponent(String(p))}`).join("&")}&error=${encodeURIComponent(m)}`);
  if (req.status !== "OPEN") return back(requisitionId, "error", `This requisition is ${STATUS_LABEL[req.status].toLowerCase()}.`);
  if (form.get("reviewed") !== "yes") return fail("Tick the box to confirm you checked the sheets.");

  const profileIds = form.getAll("p").map(String);
  const edits: Record<string, { pitch: string | null; reasonForChange: string | null }> = {};
  for (const id of profileIds) edits[id] = { pitch: String(form.get(`pitch_${id}`) ?? "").slice(0, 1500) || null, reasonForChange: String(form.get(`reason_${id}`) ?? "").slice(0, 500) || null };

  // Contacts are looked up by this client, so a forged id from another client finds nothing.
  const contacts = await db.clientContact.findMany({ where: { clientId: req.clientId }, select: { id: true } });
  const deliver = contacts.map((c) => ({ contactId: c.id, email: form.get(`email_${c.id}`) === "yes", whatsapp: form.get(`wa_${c.id}`) === "yes" })).filter((d) => d.email || d.whatsapp);

  const res = await createPack(ctx, req, { profileIds, days: Number(form.get("days") ?? 0) || null, note: String(form.get("note") ?? "").trim() || null, edits, deliver });
  if (!res.ok) return fail(res.error);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, res.problems.length ? "error" : "notice", `Pack created. ${res.queued ? `${res.queued} message${res.queued === 1 ? "" : "s"} queued. ` : ""}${res.problems.join(" ")} The link is under "Shared with the client".`.trim());
}

export async function revokeSharedPack(requisitionId: string, packId: string): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadRequisitionFor(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  // The pack must belong to this requisition, not just this consultancy.
  const pack = await db.sharePack.findFirst({ where: { id: packId, requisitionId, consultancyId: ctx.consultancyId }, select: { id: true } });
  if (pack) await revokePack(ctx, pack.id);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, "notice", "The link no longer works.");
}
