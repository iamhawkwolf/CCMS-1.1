// T8: the consultant-to-client handoff. Sheets are built from an allow-list (lib/sheet/sheet.ts), packs are opened through a
// signed link (lib/auth/tokens.ts), and a client acting from a link is held to the same rules as one in the portal.
import type { Plan, Prisma, ProfileStage } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { signToken, verifyToken, hashIp } from "@/lib/auth/tokens";
import type { Ctx } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { emailBaseUrl } from "@/lib/email/base-url";
import { queueSafely } from "@/lib/notify";
import { buildSheet, cleanText, type Sheet } from "@/lib/sheet/sheet";
import { moveProfile } from "@/lib/services/requisition";
import { notifyTeam } from "@/lib/services/team-notify";
import type { Stage } from "@/lib/requisition/stages";

export const PACK_MAX_PROFILES = 25;
/** What a client may do to a profile, from the portal or a link. Offers and joining stay with the consultant. */
export const CLIENT_STAGES: readonly Stage[] = ["SHORTLISTED", "REJECTED", "INTERVIEW_SCHEDULED"];

export type PackState = "live" | "expired" | "revoked";
export const packState = (p: { expiresAt: Date | null; revokedAt: Date | null }, now = new Date()): PackState => (p.revokedAt ? "revoked" : p.expiresAt && p.expiresAt <= now ? "expired" : "live");

export interface SheetRow { profileId: string; stage: ProfileStage; submittedAt: Date; stageChangedAt: Date; clientComment: string | null; sheet: Sheet }

const profileSelect = {
  id: true, name: true, stage: true, submittedAt: true, stageChangedAt: true, clientComment: true, currentCompany: true, experienceYears: true, expectedCtc: true, noticeDays: true, pitch: true, reasonForChange: true,
  candidate: { select: { skills: true, education: true, employers: true, location: true } },
} satisfies Prisma.ProfileSelect;

type ProfileForSheet = Prisma.ProfileGetPayload<{ select: typeof profileSelect }>;

export const toSheet = (p: ProfileForSheet, blind: boolean): Sheet =>
  buildSheet({ name: p.name, currentCompany: p.currentCompany, experienceYears: p.experienceYears === null ? null : Number(p.experienceYears), expectedCtc: p.expectedCtc, noticeDays: p.noticeDays, pitch: p.pitch, reasonForChange: p.reasonForChange, skills: p.candidate?.skills ?? [], education: p.candidate?.education ?? [], employers: p.candidate?.employers ?? [], location: p.candidate?.location ?? null }, { blind });

/** Sheets for some of a requisition's profiles, as the client will see them (blind mode follows the client's switch). */
export async function loadSheets(req: { id: string; consultancyId: string; clientId: string }, plan: Plan, profileIds?: string[]): Promise<SheetRow[]> {
  const [blind, rows] = await Promise.all([
    isFeatureOn("blind_mode", req.consultancyId, plan, req.clientId),
    db.profile.findMany({ where: { requisitionId: req.id, ...(profileIds ? { id: { in: profileIds } } : {}) }, select: profileSelect, orderBy: { submittedAt: "desc" } }),
  ]);
  return rows.map((p) => ({ profileId: p.id, stage: p.stage, submittedAt: p.submittedAt, stageChangedAt: p.stageChangedAt, clientComment: p.clientComment, sheet: toSheet(p, blind) }));
}

// ---- Creating and sending a pack (T8.4, T8.6) ----------------------------------------------------------------

export interface PackInput {
  profileIds: string[];
  days: number | null;
  note: string | null;
  /** Edits made on the review page. The sheet text is cleaned of contact details when shown, and again here when saved. */
  edits: Record<string, { pitch: string | null; reasonForChange: string | null }>;
  deliver: Array<{ contactId: string; email: boolean; whatsapp: boolean }>;
}

export type PackResult = { ok: true; packId: string; link: string | null; queued: number; problems: string[] } | { ok: false; error: string };

export const packLink = (base: string, packId: string): string => `${base}/p/${signToken("pack", packId)}`;

export async function createPack(ctx: Ctx, req: { id: string; consultancyId: string; clientId: string; title: string }, input: PackInput): Promise<PackResult> {
  const ids = [...new Set(input.profileIds)];
  if (ids.length === 0) return { ok: false, error: "Choose at least one candidate to share." };
  if (ids.length > PACK_MAX_PROFILES) return { ok: false, error: `A pack holds up to ${PACK_MAX_PROFILES} candidates.` };
  const profiles = await db.profile.findMany({ where: { id: { in: ids }, requisitionId: req.id }, select: { id: true, stage: true } });
  if (profiles.length !== ids.length) return { ok: false, error: "One of those candidates is not on this requisition." };
  if (profiles.some((p) => p.stage === "REJECTED")) return { ok: false, error: "A rejected candidate cannot be shared." };

  const expiresAt = input.days && input.days > 0 ? new Date(Date.now() + Math.min(input.days, 90) * 86_400_000) : null;
  const pack = await db.$transaction(async (tx) => {
    for (const id of ids) {
      const e = input.edits[id];
      // The same hiding rules as the sheet itself, applied when the text is saved, so a contact detail is never stored in these fields.
      if (e) await tx.profile.update({ where: { id }, data: { pitch: cleanText(e.pitch), reasonForChange: cleanText(e.reasonForChange) } });
    }
    return tx.sharePack.create({ data: { consultancyId: ctx.consultancyId, requisitionId: req.id, note: input.note ? input.note.slice(0, 500) : null, expiresAt, createdById: ctx.userId, items: { create: ids.map((profileId) => ({ profileId })) } } });
  });
  await audit(ctx.consultancyId, ctx.userId, "pack.create", "SharePack", pack.id, { requisitionId: req.id, profiles: ids.length, days: input.days });

  const base = await emailBaseUrl();
  const problems: string[] = [];
  let queued = 0;
  if (input.deliver.length && !base) problems.push("APP_URL is not set, so no link could be sent. Copy the link from the pack and send it yourself.");
  else if (base && input.deliver.length) {
    const contacts = await db.clientContact.findMany({ where: { id: { in: input.deliver.map((d) => d.contactId) }, clientId: req.clientId } });
    const consultancy = await db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId }, select: { name: true } });
    const link = packLink(base, pack.id);
    for (const c of contacts) {
      const want = input.deliver.find((d) => d.contactId === c.id)!;
      const common = { consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: req.clientId };
      if (want.email && c.email) {
        const r = await queueSafely({ ...common, channel: "EMAIL", to: c.email, template: "profile_pack", payload: { count: ids.length, requisition: req.title, consultancy: consultancy.name, href: `/p/${signToken("pack", pack.id)}` }, dedupeKey: `pack:${pack.id}:EMAIL:${c.email.toLowerCase()}` });
        if (r === "queued") queued++;
        else problems.push(`Email to ${c.name} was not queued (${r}).`);
      }
      if (want.whatsapp && c.phone) {
        const r = await queueSafely({ ...common, channel: "WHATSAPP", to: c.phone, template: "profile_pack_shared", payload: { consultancy: consultancy.name, count: ids.length, requisition: req.title, link }, dedupeKey: `pack:${pack.id}:WHATSAPP:${c.phone.replace(/\D/g, "")}` });
        if (r === "queued") queued++;
        else problems.push(r === "skipped" ? `WhatsApp to ${c.name} was skipped: WhatsApp is switched off for this client.` : `WhatsApp to ${c.name} was not queued (${r}).`);
      }
    }
  }
  return { ok: true, packId: pack.id, link: base ? packLink(base, pack.id) : null, queued, problems };
}

export interface PackSummary {
  id: string;
  createdAt: Date;
  expiresAt: Date | null;
  state: PackState;
  note: string | null;
  count: number;
  views: number;
  lastViewedAt: Date | null;
  perProfile: Array<{ profileId: string; name: string; views: number }>;
  deliveries: Array<{ channel: string; to: string; status: string; error: string | null; sentAt: Date | null }>;
}

/** Packs for a requisition with who was sent what, how often it was opened and which candidates were looked at. */
export async function listPacks(ctx: Pick<Ctx, "consultancyId">, requisitionId: string): Promise<PackSummary[]> {
  const packs = await db.sharePack.findMany({
    where: { requisitionId, consultancyId: ctx.consultancyId },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { items: { include: { profile: { select: { id: true, name: true } } } }, views: { select: { profileId: true, viewedAt: true } } },
  });
  if (packs.length === 0) return [];
  const notes = await db.notification.findMany({ where: { consultancyId: ctx.consultancyId, OR: packs.map((p) => ({ dedupeKey: { startsWith: `pack:${p.id}:` } })) }, select: { dedupeKey: true, channel: true, to: true, status: true, error: true, sentAt: true } });
  return packs.map((p) => {
    const opens = p.views.filter((v) => !v.profileId);
    return {
      id: p.id, createdAt: p.createdAt, expiresAt: p.expiresAt, state: packState(p), note: p.note, count: p.items.length,
      views: opens.length, lastViewedAt: p.views.length ? p.views.reduce((m, v) => (v.viewedAt > m ? v.viewedAt : m), p.views[0]!.viewedAt) : null,
      perProfile: p.items.map((i) => ({ profileId: i.profileId, name: i.profile.name, views: p.views.filter((v) => v.profileId === i.profileId).length })),
      deliveries: notes.filter((n) => n.dedupeKey?.startsWith(`pack:${p.id}:`)).map((n) => ({ channel: n.channel, to: n.to, status: n.status, error: n.error, sentAt: n.sentAt })),
    };
  });
}

export async function revokePack(ctx: Pick<Ctx, "consultancyId" | "userId">, packId: string): Promise<boolean> {
  const r = await db.sharePack.updateMany({ where: { id: packId, consultancyId: ctx.consultancyId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (r.count) await audit(ctx.consultancyId, ctx.userId, "pack.revoke", "SharePack", packId);
  return r.count === 1;
}

// ---- Opening a pack (no login) ----------------------------------------------------------------------------

export async function loadPackForToken(token: string) {
  const id = verifyToken("pack", token);
  if (!id) return null;
  const pack = await db.sharePack.findUnique({ where: { id }, include: { items: { select: { profileId: true } }, requisition: { include: { client: { select: { id: true, name: true } }, owner: { select: { id: true } } } } } });
  if (!pack || packState(pack) !== "live") return null;
  // A pack stays closed if the requisition tracker was switched off for the client after it was shared.
  const consultancy = await db.consultancy.findUnique({ where: { id: pack.consultancyId }, select: { id: true, name: true, plan: true, logoKey: true, logoUpdatedAt: true, brandColor: true } });
  if (!consultancy || !(await isFeatureOn("requisition_tracker", consultancy.id, consultancy.plan, pack.requisition.clientId))) return null;
  return { pack, consultancy };
}

/** One row per open, unless the same visitor opened the same thing in the last five minutes (a reload is not a new look). */
export async function recordPackView(packId: string, profileId: string | null, ip: string | null, userAgent: string | null): Promise<void> {
  const ipTag = hashIp(ip);
  const recent = await db.sharePackView.findFirst({ where: { packId, profileId, ipTag, viewedAt: { gt: new Date(Date.now() - 5 * 60_000) } }, select: { id: true } });
  if (recent) return;
  await db.sharePackView.create({ data: { packId, profileId, ipTag, userAgent: userAgent?.slice(0, 200) ?? null } });
}

/** A client acting from the link: shortlist, reject or ask for an interview, on a profile that is in this pack. */
export async function reviewFromPack(token: string, profileId: string, to: string, comment: string | null, who: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const loaded = await loadPackForToken(token);
  if (!loaded) return { ok: false, error: "This link is no longer available." };
  const { pack, consultancy } = loaded;
  if (!pack.items.some((i) => i.profileId === profileId)) return { ok: false, error: "That candidate is not in this pack." };
  if (!(CLIENT_STAGES as readonly string[]).includes(to)) return { ok: false, error: "That action is not available." };
  const name = who?.trim().slice(0, 60) || null;
  const text = [name ? `(${name})` : null, comment?.trim().slice(0, 500) || null].filter(Boolean).join(" ") || null;
  const res = await moveProfile(profileId, to as Stage, { comment: text, actorId: `link:${pack.id}`, consultancyId: pack.consultancyId, plan: consultancy.plan, clientId: pack.requisition.clientId });
  if (!res.ok) return { ok: false, error: res.error ?? "Could not record that." };
  await notifyTeam(pack.consultancyId, consultancy.plan, pack.requisition.clientId, "client_reviewed_profile", { requisition: pack.requisition.title, stage: to, comment: text, href: `/app/requisitions/${pack.requisitionId}` }, { ownerId: pack.requisition.ownerId });
  return { ok: true };
}
