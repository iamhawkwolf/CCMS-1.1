// T40 database side of public job links. The rules are in src/lib/joblink/*; this file loads and writes.
//
// Two halves:
//   Staff (a Ctx): make, change, turn off and regenerate a link; send it; see views and applications. Every function starts
//   from the tenant boundary: the requisition must be loaded with loadRequisitionFor (clientScope / getClientFor).
//   Public (no login): open a link by its secret, count a view, take an application. The secret is stored only as a hash.
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import type { Ctx } from "@/lib/auth/context";
import { decryptSecret, deriveKey, encryptSecret, encryptionKey } from "@/lib/crypto/secret";
import { hashIp } from "@/lib/auth/tokens";
import { loadSettings } from "@/lib/features/server";
import { resolveFeature } from "@/lib/features/resolve";
import { hashToken, newToken } from "@/lib/team/invites";
import { queueSafely } from "@/lib/notify";
import { getStore } from "@/lib/storage";
import { MAX_RESUME_BYTES, detectKind } from "@/lib/resume/file";
import { readFile, sha256, uploadKeyPattern } from "@/lib/services/resume-intake";
import { findCandidateByKeys } from "@/lib/services/candidate";
import { keysOf } from "@/lib/candidate/fields";
import { loadRequisitionFor } from "@/lib/services/requisition-admin";
import { CONSENT_VERSION, TYPED_FIELDS, mergeIntoExtracted, type ApplicationInput } from "@/lib/joblink/apply";
import { buildPublicJob, expiryFromDays, linkPath, linkState, linkUrl, publicText, shouldCountView, storedFields, type JobField, type LinkState, type PublicJob } from "@/lib/joblink/rules";

type Requisition = NonNullable<Awaited<ReturnType<typeof loadRequisitionFor>>>;

// ---- Staff: making and changing a link ---------------------------------------------------------------------------

export interface LinkSettings { fields: JobField[]; showClient: boolean; days: number | string | null }

/** The requisition's current link: the newest one that has not been turned off. Older, turned-off links are kept for their numbers. */
async function currentLink(requisitionId: string, consultancyId: string) {
  return db.jobLink.findFirst({ where: { requisitionId, consultancyId, revokedAt: null }, orderBy: { createdAt: "desc" } });
}

/**
 * Keys that may seal a link's secret, best first: ENCRYPTION_KEY, else SESSION_SECRET (always set in production). Sealing lets staff
 * copy the same link again later; the public page itself only ever needs the hash. If the key later changes, the link keeps working
 * for candidates and staff are asked to make a new one.
 */
function sealKeys(): Buffer[] {
  const keys: Buffer[] = [];
  try {
    keys.push(encryptionKey());
  } catch {
    /* not set */
  }
  const session = process.env.SESSION_SECRET;
  if (session && session.length >= 16) keys.push(deriveKey(session));
  else if (process.env.NODE_ENV !== "production") keys.push(deriveKey("dev-only-insecure-secret-change-me"));
  return keys;
}

function sealToken(token: string): string | null {
  const k = sealKeys()[0];
  return k ? encryptSecret(token, k) : null;
}

/** The link's secret, or null when no current key can read it. */
function openToken(sealed: string): string | null {
  for (const k of sealKeys()) {
    try {
      return decryptSecret(sealed, k);
    } catch {
      /* try the next key */
    }
  }
  return null;
}

export type MakeResult = { ok: true; linkId: string; token: string } | { ok: false; error: string };

/** A new link for the requisition. Any link that is still on is turned off first, so there is one live link at a time. */
export async function createJobLink(ctx: Ctx, req: Requisition, s: LinkSettings, now = new Date()): Promise<MakeResult> {
  if (req.status !== "OPEN") return { ok: false, error: "Only an open requisition can have a job link." };
  const token = newToken();
  const row = await db.$transaction(async (tx) => {
    await tx.jobLink.updateMany({ where: { requisitionId: req.id, consultancyId: ctx.consultancyId, revokedAt: null }, data: { revokedAt: now } });
    return tx.jobLink.create({
      data: { consultancyId: ctx.consultancyId, requisitionId: req.id, tokenHash: hashToken(token), tokenEnc: sealToken(token), fields: s.fields, showClient: s.showClient, expiresAt: expiryFromDays(s.days, now), createdById: ctx.userId },
    });
  });
  await audit(ctx.consultancyId, ctx.userId, "joblink.create", "JobLink", row.id, { requisitionId: req.id, fields: s.fields, showClient: s.showClient, expiresAt: row.expiresAt?.toISOString() ?? null });
  return { ok: true, linkId: row.id, token };
}

/** Same settings, a new secret: the old address stops working at once. */
export async function regenerateJobLink(ctx: Ctx, req: Requisition, now = new Date()): Promise<MakeResult> {
  const cur = await currentLink(req.id, ctx.consultancyId);
  if (!cur) return { ok: false, error: "There is no link to replace. Make one first." };
  const days = cur.expiresAt ? Math.max(1, Math.ceil((cur.expiresAt.getTime() - now.getTime()) / 86_400_000)) : null;
  const res = await createJobLink(ctx, req, { fields: storedFields(cur.fields), showClient: cur.showClient, days }, now);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "joblink.regenerate", "JobLink", res.linkId, { replaced: cur.id });
  return res;
}

export async function turnOffJobLink(ctx: Ctx, req: Requisition, linkId: string): Promise<boolean> {
  const r = await db.jobLink.updateMany({ where: { id: linkId, requisitionId: req.id, consultancyId: ctx.consultancyId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (r.count) await audit(ctx.consultancyId, ctx.userId, "joblink.off", "JobLink", linkId, { requisitionId: req.id });
  return r.count === 1;
}

/** Changes what the page shows and when it expires, without changing the address. */
export async function updateJobLinkSettings(ctx: Ctx, req: Requisition, linkId: string, s: LinkSettings, now = new Date()): Promise<boolean> {
  const r = await db.jobLink.updateMany({ where: { id: linkId, requisitionId: req.id, consultancyId: ctx.consultancyId, revokedAt: null }, data: { fields: s.fields, showClient: s.showClient, expiresAt: expiryFromDays(s.days, now) } });
  if (r.count) await audit(ctx.consultancyId, ctx.userId, "joblink.update", "JobLink", linkId, { fields: s.fields, showClient: s.showClient });
  return r.count === 1;
}

// ---- Staff: what the panel shows -------------------------------------------------------------------------------

export interface LinkSummary {
  id: string;
  state: LinkState;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  fields: JobField[];
  showClient: boolean;
  views: number;
  lastViewedAt: Date | null;
  applications: number;
  /** The full address, when the secret can be read back. Null when it cannot (the server's secret key changed since, or no APP_URL). */
  url: string | null;
}

export async function listJobLinks(ctx: Pick<Ctx, "consultancyId">, requisitionId: string, base: string | null): Promise<LinkSummary[]> {
  const rows = await db.jobLink.findMany({ where: { requisitionId, consultancyId: ctx.consultancyId }, orderBy: { createdAt: "desc" }, take: 10, include: { _count: { select: { views: true, applications: true } }, views: { orderBy: { viewedAt: "desc" }, take: 1, select: { viewedAt: true } } } });
  return rows.map((l) => {
    const state = linkState(l);
    const token = state === "live" && l.tokenEnc && base ? openToken(l.tokenEnc) : null;
    const url = token && base ? linkUrl(base, token) : null;
    return { id: l.id, state, createdAt: l.createdAt, expiresAt: l.expiresAt, revokedAt: l.revokedAt, fields: storedFields(l.fields), showClient: l.showClient, views: l._count.views, lastViewedAt: l.views[0]?.viewedAt ?? null, applications: l._count.applications, url };
  });
}

export interface ApplicationRow {
  id: string;
  name: string;
  phone: string;
  email: string;
  currentCompany: string | null;
  noticeDays: number | null;
  expectedCtc: number | null;
  resumeName: string | null;
  createdAt: Date;
  consentAt: Date;
  candidateId: string | null;
  /** waiting: in the review queue. submitted: a profile now exists on this requisition. held: matched a do-not-submit record. closed: discarded from the queue. */
  state: "waiting" | "submitted" | "held" | "closed";
  uploadId: string | null;
}

/** Applications that came in through job links, newest first, with where each one stands now. */
export async function listApplications(ctx: Pick<Ctx, "consultancyId">, requisitionId: string): Promise<ApplicationRow[]> {
  const apps = await db.jobApplication.findMany({ where: { requisitionId, consultancyId: ctx.consultancyId }, orderBy: { createdAt: "desc" }, take: 100 });
  if (apps.length === 0) return [];
  const [uploads, profiles] = await Promise.all([
    db.resumeUpload.findMany({ where: { consultancyId: ctx.consultancyId, requisitionId, id: { in: apps.map((a) => a.uploadId).filter((x): x is string => !!x) } }, select: { id: true } }),
    db.profile.findMany({ where: { requisitionId }, select: { candidateId: true, phoneKey: true, emailKey: true } }),
  ]);
  const waiting = new Set(uploads.map((u) => u.id));
  return apps.map((a) => {
    const onIt = profiles.some((p) => (a.candidateId && p.candidateId === a.candidateId) || (a.phoneKey && p.phoneKey === a.phoneKey) || (a.emailKey && p.emailKey === a.emailKey));
    const state: ApplicationRow["state"] = a.status === "HELD" ? "held" : onIt ? "submitted" : a.uploadId && waiting.has(a.uploadId) ? "waiting" : "closed";
    return { id: a.id, name: a.name, phone: a.phone, email: a.email, currentCompany: a.currentCompany, noticeDays: a.noticeDays, expectedCtc: a.expectedCtc, resumeName: a.resumeName, createdAt: a.createdAt, consentAt: a.consentAt, candidateId: a.candidateId, state, uploadId: a.uploadId };
  });
}

// ---- Staff: sending the link ---------------------------------------------------------------------------------

export interface SendInput { phone: string | null; email: string | null }
export type SendResult = { ok: true; queued: number; problems: string[] } | { ok: false; error: string };

/** Queues the link to one candidate by WhatsApp and/or email. The link in the message is built from APP_URL only, never from the request. */
export async function sendJobLink(ctx: Ctx, req: Requisition, linkId: string, to: SendInput, base: string | null): Promise<SendResult> {
  if (!to.phone && !to.email) return { ok: false, error: "Enter a phone number or an email address to send it to." };
  if (!base) return { ok: false, error: "APP_URL is not set, so no link can be sent. Copy the link and send it yourself." };
  const l = await db.jobLink.findFirst({ where: { id: linkId, requisitionId: req.id, consultancyId: ctx.consultancyId } });
  if (!l || linkState(l) !== "live") return { ok: false, error: "That link is not on." };
  if (!l.tokenEnc) return { ok: false, error: "This link cannot be sent from here because its secret was not kept. Make a new link." };
  const token = openToken(l.tokenEnc);
  if (!token) return { ok: false, error: "The link's secret can no longer be read (the server's secret key changed). Make a new link." };
  const [consultancy, client] = await Promise.all([db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId }, select: { name: true } }), db.client.findUniqueOrThrow({ where: { id: req.clientId }, select: { name: true } })]);
  // The role as the public page shows it, so the message never names a client the page hides.
  const role = publicText(req.title, { hideClient: !l.showClient, clientName: client.name });
  const url = linkUrl(base, token);
  const common = { consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: req.clientId };
  const problems: string[] = [];
  let queued = 0;
  const stamp = Date.now();
  if (to.phone) {
    const r = await queueSafely({ ...common, channel: "WHATSAPP", to: to.phone, template: "job_link_shared", payload: { consultancy: consultancy.name, role, link: url }, dedupeKey: `joblink:${l.id}:WHATSAPP:${to.phone.replace(/\D/g, "")}:${stamp}` });
    if (r === "queued") queued++;
    else problems.push(r === "skipped" ? "WhatsApp was skipped: WhatsApp is switched off for this client." : r === "invalid" ? "That phone number does not look right." : `WhatsApp was not queued (${r}).`);
  }
  if (to.email) {
    const r = await queueSafely({ ...common, channel: "EMAIL", to: to.email, template: "job_link", payload: { consultancy: consultancy.name, role, href: linkPath(token) }, dedupeKey: `joblink:${l.id}:EMAIL:${to.email.toLowerCase()}:${stamp}` });
    if (r === "queued") queued++;
    else problems.push(`The email was not queued (${r}).`);
  }
  // The recipient's number or address is personal data: the audit trail says only that a message went out, and by which channel.
  await audit(ctx.consultancyId, ctx.userId, "joblink.send", "JobLink", l.id, { whatsapp: !!to.phone, email: !!to.email, queued });
  return { ok: true, queued, problems };
}

// ---- Public: opening a link ------------------------------------------------------------------------------------

export type PublicLink = NonNullable<Awaited<ReturnType<typeof loadPublicLink>>>;

/**
 * The link for a secret, with its requisition, consultancy and the job as it may be shown. Null for anything that is not a
 * live link on a feature that is still switched on: the caller shows the same "not found" page for all of them, so a visitor
 * cannot tell a wrong address from a withdrawn one.
 */
export async function loadPublicLink(token: string, now = new Date()) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const link = await db.jobLink.findUnique({ where: { tokenHash: hashToken(token) }, include: { requisition: { include: { client: { select: { id: true, name: true } }, consultancy: { select: { id: true, name: true, plan: true, status: true, logoKey: true, logoUpdatedAt: true, brandColor: true } } } } } });
  if (!link || linkState(link, now) !== "live") return null;
  const req = link.requisition;
  const s = await loadSettings(req.consultancyId, req.clientId);
  const plan = req.consultancy.plan;
  if (!resolveFeature("requisition_tracker", plan, s.account, s.client).enabled || !resolveFeature("job_links", plan, s.account, s.client).enabled) return null;
  const fields = storedFields(link.fields);
  const jd = fields.includes("description") ? await db.jobDescription.findFirst({ where: { requisitionId: req.id, approved: true }, orderBy: { createdAt: "desc" }, select: { maskedText: true } }) : null;
  const job: PublicJob = buildPublicJob({ title: req.title, location: req.location, experienceMin: req.experienceMin, experienceMax: req.experienceMax, skills: req.skills, openings: req.openings, description: jd?.maskedText ?? null, clientName: req.client.name }, fields, link.showClient);
  return { link, req, consultancy: req.consultancy, job, accepting: req.status === "OPEN" && req.consultancy.status === "ACTIVE", paused: req.consultancy.status === "SUSPENDED" };
}

/** Counts a view unless this visitor was counted in the last half hour. Never throws: a counting problem must not break the page. */
export async function recordView(linkId: string, ip: string | null, userAgent: string | null, now = new Date()): Promise<void> {
  try {
    const ipTag = hashIp(ip);
    const last = await db.jobLinkView.findFirst({ where: { linkId, ipTag }, orderBy: { viewedAt: "desc" }, select: { viewedAt: true } });
    if (shouldCountView(last?.viewedAt ?? null, now)) await db.jobLinkView.create({ data: { linkId, ipTag, userAgent: userAgent?.slice(0, 200) ?? null } });
  } catch (e) {
    console.error("[joblink] could not record a view:", e instanceof Error ? e.message : e);
  }
}

// ---- Public: taking an application -------------------------------------------------------------------------------

export type ApplyResult = { ok: true } | { ok: false; error: string };

/** The person who owns the resume queue row: the link's maker, else the requisition's recruiter or creator, else any active admin. */
async function queueOwner(link: { createdById: string | null }, req: { ownerId: string | null; createdById: string | null; consultancyId: string }): Promise<string | null> {
  for (const id of [link.createdById, req.ownerId, req.createdById]) {
    if (!id) continue;
    if (await db.user.findFirst({ where: { id, consultancyId: req.consultancyId, active: true, role: { not: "CLIENT_USER" } }, select: { id: true } })) return id;
  }
  return (await db.user.findFirst({ where: { consultancyId: req.consultancyId, active: true, role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } }))?.id ?? null;
}

const discard = (key: string): Promise<void> => getStore().delete(key).catch(() => undefined);

/**
 * A candidate applied. The resume was uploaded straight to storage first (key); here it is checked by its first bytes, read
 * (never by the outside scan reader: an anonymous visitor must not spend the consultancy's OCR budget), and put in the
 * consultant's review queue with the typed details on top. Nothing is shown to the client, and no profile is made.
 *
 * Someone who is already in the pool is matched but NOT changed: a stranger typing a known phone number must not be able to
 * overwrite that person's record. The application keeps what was typed; the consultant decides at review.
 */
export async function submitApplication(pub: PublicLink, input: ApplicationInput, resumeKey: string, fileName: string, ip: string | null, now = new Date()): Promise<ApplyResult> {
  const { link, req } = pub;
  const consultancyId = req.consultancyId;
  const fail = async (error: string): Promise<ApplyResult> => {
    await discard(resumeKey);
    return { ok: false, error };
  };
  if (!pub.accepting) return fail("This role is no longer taking applications.");
  if (!uploadKeyPattern(consultancyId).test(resumeKey)) return { ok: false, error: "That file was not uploaded the usual way. Please upload it again." };
  if (await db.resumeUpload.findFirst({ where: { consultancyId, key: resumeKey }, select: { id: true } })) return { ok: false, error: "That file was already used. Please upload it again." };

  const buf = await getStore().get(resumeKey);
  if (!buf) return { ok: false, error: "Your resume could not be found. Please upload it again." };
  if (buf.length === 0 || buf.length > MAX_RESUME_BYTES) return fail(buf.length === 0 ? "The file is empty." : `The file is over ${Math.round(MAX_RESUME_BYTES / 1048576)} MB.`);
  const kind = detectKind(buf);
  if (!kind) return fail("Only PDF and Word (.docx) resumes are accepted.");

  const pk = keysOf({ phone: input.phone, email: input.email, skills: [] });
  // The same person applying again (or already on this requisition) is thanked and nothing more is stored.
  const [earlier, onIt] = await Promise.all([
    db.jobApplication.findFirst({ where: { requisitionId: req.id, consultancyId, OR: [...(pk.phoneKey ? [{ phoneKey: pk.phoneKey }] : []), ...(pk.emailKey ? [{ emailKey: pk.emailKey }] : [])] }, select: { id: true } }),
    db.profile.findFirst({ where: { requisitionId: req.id, OR: [...(pk.phoneKey ? [{ phoneKey: pk.phoneKey }] : []), ...(pk.emailKey ? [{ emailKey: pk.emailKey }] : [])] }, select: { id: true } }),
  ]);
  if (earlier || onIt) {
    await discard(resumeKey);
    return { ok: true };
  }

  const existing = await findCandidateByKeys(db, consultancyId, input.phone, input.email);
  const held = !!existing?.doNotSubmit;
  const owner = held ? null : await queueOwner(link, req);
  if (!held && !owner) return fail("This job is not taking applications right now.");
  const read = held ? null : await readFile(buf, kind, false);

  const created = await db.$transaction(async (tx) => {
    let candidateId = existing?.id ?? null;
    if (!existing) {
      const d = { name: input.name, phone: input.phone, email: input.email, currentCompany: input.currentCompany, location: null, experienceYears: null, currentCtc: null, expectedCtc: input.expectedCtc, noticeDays: input.noticeDays, skills: [] as string[], tags: [] as string[] };
      // Consent is recorded with the time it was given, on the candidate (a new person) and on the application (always).
      candidateId = (await tx.candidate.create({ data: { ...d, ...keysOf(d), consultancyId, source: "JOB_LINK", consentMethod: "ONLINE_FORM", consentAt: now, consentNote: `Ticked on a job link (${CONSENT_VERSION})` } })).id;
    }
    let uploadId: string | null = null;
    if (read && owner) {
      const confidence = (read.confidence ?? {}) as { unsure?: string[] };
      const up = await tx.resumeUpload.create({
        data: {
          consultancyId, requisitionId: req.id, key: resumeKey, fileName: fileName.replace(/[^\w .()-]/g, "").slice(0, 120) || "resume", size: buf.length,
          extracted: mergeIntoExtracted(read.extracted as Record<string, unknown>, input) as Prisma.InputJsonValue,
          confidence: { ...confidence, unsure: (confidence.unsure ?? []).filter((f) => !(TYPED_FIELDS as readonly string[]).includes(f)) } as Prisma.InputJsonValue,
          kind, ocr: false, source: "JOB_LINK", sourceRef: `job:${link.id}`, sha256: sha256(buf), createdById: owner,
        },
      });
      uploadId = up.id;
    }
    return tx.jobApplication.create({
      data: { consultancyId, requisitionId: req.id, linkId: link.id, candidateId, status: held ? "HELD" : "RECEIVED", name: input.name, phone: input.phone, email: input.email, phoneKey: pk.phoneKey, emailKey: pk.emailKey, currentCompany: input.currentCompany, noticeDays: input.noticeDays, expectedCtc: input.expectedCtc, resumeName: held ? null : fileName.replace(/[^\w .()-]/g, "").slice(0, 120) || "resume", uploadId, consentAt: now, consentVersion: CONSENT_VERSION, ipTag: hashIp(ip) },
    });
  });
  // A held application keeps no file: the person is on the do-not-submit list, so nothing about them is kept beyond the record of the application.
  if (held) await discard(resumeKey);
  await audit(consultancyId, null, "joblink.apply", "JobApplication", created.id, { linkId: link.id, requisitionId: req.id, matched: !!existing, held });
  if (owner) {
    await queueSafely({ consultancyId, plan: pub.consultancy.plan, clientId: req.clientId, channel: "IN_APP", to: req.ownerId ?? owner, template: "job_application_received", payload: { candidate: input.name, requisition: req.title, href: `/app/requisitions/${req.id}` }, dedupeKey: `jobapp:${created.id}` });
  }
  return { ok: true };
}
