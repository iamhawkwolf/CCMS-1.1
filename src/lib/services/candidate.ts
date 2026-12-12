// T6: database side of the candidate pool. The rules are in src/lib/candidate/*; this file loads and writes.
//
// Who sees what: the pool belongs to the consultancy, so every staff member can search it (that is what a pool is for).
// But a candidate's history (which requisition, which client, what stage) is client data, so it is filtered by the same
// clientScope as everything else; consultants are told how many entries they cannot see, never what they are.
import type { ConsentMethod, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { clientScope, type Ctx } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { emailKey, phoneKey } from "@/lib/requisition/stages";
import { keysOf, refreshFromSubmission, type CandidateDetails } from "@/lib/candidate/fields";
import { duplicateGroups, planMerge, sharedRequisitions, type DupeGroup, type MergeSide } from "@/lib/candidate/duplicates";
import { planImport, reportRows, type ImportPlan, type Mapping } from "@/lib/candidate/import";
import { suggest, type Suggestion } from "@/lib/candidate/match";
import { skillKeys } from "@/lib/candidate/fields";

type Tx = Prisma.TransactionClient;

const detailsOf = (c: { name: string; phone: string | null; email: string | null; currentCompany: string | null; location: string | null; experienceYears: Prisma.Decimal | null; currentCtc: number | null; expectedCtc: number | null; noticeDays: number | null; skills: string[]; tags: string[] }): CandidateDetails => ({
  name: c.name, phone: c.phone, email: c.email, currentCompany: c.currentCompany, location: c.location,
  experienceYears: c.experienceYears === null ? null : Number(c.experienceYears), currentCtc: c.currentCtc, expectedCtc: c.expectedCtc, noticeDays: c.noticeDays, skills: c.skills, tags: c.tags,
});

/** The pool's record for this phone or email, phone first. Null when this is a new person. */
export async function findCandidateByKeys(tx: Tx | typeof db, consultancyId: string, phone: string | null | undefined, email: string | null | undefined) {
  const pk = phoneKey(phone);
  const ek = emailKey(email);
  if (!pk && !ek) return null;
  const matches = await tx.candidate.findMany({ where: { consultancyId, OR: [...(pk ? [{ phoneKey: pk }] : []), ...(ek ? [{ emailKey: ek }] : [])] }, orderBy: { createdAt: "asc" }, take: 5 });
  return matches.find((m) => pk && m.phoneKey === pk) ?? matches[0] ?? null;
}

export interface SubmissionInput extends Partial<CandidateDetails> {
  name: string;
  education?: string[];
  employers?: string[];
  /** What the resume says beyond the headline fields (T38). */
  currentTitle?: string | null;
  summary?: string | null;
  workHistory?: string[];
  certifications?: string[];
  languages?: string[];
}

const union = (a: string[], b: string[] | undefined, max: number): string[] => [...new Set([...a, ...(b ?? [])])].slice(0, max);

/**
 * A profile is being submitted. Finds the person in the pool (or the one named by `candidateId`) and brings their record up
 * to date, or adds them. A do-not-submit candidate is refused here, so no route into submission can skip the check.
 */
export async function resolveCandidateForProfile(tx: Tx, consultancyId: string, input: SubmissionInput, actorId: string, candidateId?: string, opts: { fromPool?: boolean } = {}): Promise<{ ok: true; candidateId: string; created: boolean } | { ok: false; error: string }> {
  const existing = candidateId ? await tx.candidate.findFirst({ where: { id: candidateId, consultancyId } }) : await findCandidateByKeys(tx, consultancyId, input.phone, input.email);
  if (candidateId && !existing) return { ok: false, error: "That candidate is not in your pool any more." };
  if (existing) {
    // Adding someone to the pool does not submit them anywhere, so the do-not-submit flag only stops a real submission.
    if (existing.doNotSubmit && !opts.fromPool) return { ok: false, error: `${existing.name} is marked do-not-submit${existing.doNotSubmitReason ? `: ${existing.doNotSubmitReason}` : ""}. Remove the flag on their record first if that has changed.` };
    const patch = refreshFromSubmission(detailsOf(existing), input);
    if (patch) {
      const merged = { ...detailsOf(existing), ...patch };
      await tx.candidate.update({ where: { id: existing.id }, data: { ...patch, ...keysOf(merged) } });
    }
    // What the resume said about schooling and past employers builds up across submissions.
    const edu = union(existing.education, input.education, 12);
    const emp = union(existing.employers, input.employers, 20);
    if (edu.length !== existing.education.length || emp.length !== existing.employers.length) await tx.candidate.update({ where: { id: existing.id }, data: { education: edu, employers: emp } });
    // The newest resume describes the person best: its role, summary and job list replace the old ones when it has them. Certifications and languages build up.
    const more: Prisma.CandidateUpdateInput = {};
    if (input.currentTitle) more.currentTitle = input.currentTitle;
    if (input.summary) more.summary = input.summary;
    if (input.workHistory?.length) more.workHistory = input.workHistory.slice(0, 20);
    if (input.certifications?.length) more.certifications = union(existing.certifications, input.certifications, 20);
    if (input.languages?.length) more.languages = union(existing.languages, input.languages, 12);
    if (Object.keys(more).length) await tx.candidate.update({ where: { id: existing.id }, data: more });
    return { ok: true, candidateId: existing.id, created: false };
  }
  const d: CandidateDetails = { name: input.name, phone: input.phone ?? null, email: input.email ?? null, currentCompany: input.currentCompany ?? null, location: input.location ?? null, experienceYears: input.experienceYears ?? null, currentCtc: input.currentCtc ?? null, expectedCtc: input.expectedCtc ?? null, noticeDays: input.noticeDays ?? null, skills: input.skills ?? [], tags: [] };
  const c = await tx.candidate.create({ data: { ...d, ...keysOf(d), education: input.education ?? [], employers: input.employers ?? [], currentTitle: input.currentTitle ?? null, summary: input.summary ?? null, workHistory: (input.workHistory ?? []).slice(0, 20), certifications: (input.certifications ?? []).slice(0, 20), languages: (input.languages ?? []).slice(0, 12), consultancyId, source: opts.fromPool ? "MANUAL" : "REQUISITION", createdById: actorId } });
  return { ok: true, candidateId: c.id, created: true };
}

// ---- History (T6.4) -----------------------------------------------------------------------------------------

export interface HistoryRow {
  profileId: string;
  requisitionId: string;
  requisitionTitle: string;
  requisitionStatus: string;
  clientId: string;
  clientName: string;
  stage: string;
  submittedAt: Date;
  submittedBy: string | null;
  clientComment: string | null;
  hasResume: boolean;
  lastChange: Date;
}

/** Every requisition this person was submitted to, at clients the viewer may see, plus a count of the ones they may not. */
export async function loadHistory(ctx: Ctx, candidateId: string): Promise<{ rows: HistoryRow[]; hidden: number }> {
  const visible: Prisma.ProfileWhereInput = { candidateId, requisition: { consultancyId: ctx.consultancyId, client: clientScope(ctx) } };
  const [profiles, total] = await Promise.all([
    db.profile.findMany({
      where: visible,
      orderBy: { submittedAt: "desc" },
      include: { requisition: { select: { id: true, title: true, status: true, client: { select: { id: true, name: true } } } }, events: { orderBy: { at: "asc" }, take: 1, select: { actorId: true } } },
    }),
    db.profile.count({ where: { candidateId, requisition: { consultancyId: ctx.consultancyId } } }),
  ]);
  const ids = [...new Set(profiles.map((p) => p.events[0]?.actorId).filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids }, consultancyId: ctx.consultancyId }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  return {
    hidden: total - profiles.length,
    rows: profiles.map((p) => ({
      profileId: p.id, requisitionId: p.requisition.id, requisitionTitle: p.requisition.title, requisitionStatus: p.requisition.status, clientId: p.requisition.client.id, clientName: p.requisition.client.name,
      stage: p.stage, submittedAt: p.submittedAt, submittedBy: p.events[0]?.actorId ? (nameOf.get(p.events[0].actorId) ?? null) : null, clientComment: p.clientComment, hasResume: !!p.resumeKey, lastChange: p.stageChangedAt,
    })),
  };
}

// ---- Duplicates and merging (T6.5) --------------------------------------------------------------------------

export interface DupeCard { reasons: string[]; members: Array<{ id: string; name: string; phone: string | null; email: string | null; currentCompany: string | null; location: string | null; profiles: number; createdAt: Date }> }

/** Probable duplicates across the whole pool (up to 2,000 records are compared). */
export async function loadDuplicateCards(ctx: Ctx, limit = 25): Promise<DupeCard[]> {
  const rows = await db.candidate.findMany({ where: { consultancyId: ctx.consultancyId }, select: { id: true, name: true, phone: true, email: true, phoneKey: true, emailKey: true, currentCompany: true, location: true, createdAt: true, _count: { select: { profiles: true } } }, orderBy: { createdAt: "asc" }, take: 2000 });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return duplicateGroups(rows).slice(0, limit).map((g: DupeGroup) => ({
    reasons: g.reasons,
    members: g.ids.map((id) => {
      const r = byId.get(id)!;
      return { id, name: r.name, phone: r.phone, email: r.email, currentCompany: r.currentCompany, location: r.location, profiles: r._count.profiles, createdAt: r.createdAt };
    }),
  }));
}

export async function mergeCandidates(ctx: Ctx, targetId: string, sourceId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (targetId === sourceId) return { ok: false, error: "Choose two different records." };
  const [target, source] = await Promise.all([
    db.candidate.findFirst({ where: { id: targetId, consultancyId: ctx.consultancyId }, include: { profiles: { select: { requisitionId: true } } } }),
    db.candidate.findFirst({ where: { id: sourceId, consultancyId: ctx.consultancyId }, include: { profiles: { select: { requisitionId: true } } } }),
  ]);
  if (!target || !source) return { ok: false, error: "One of the records was not found." };
  const clash = sharedRequisitions(target.profiles.map((p) => p.requisitionId), source.profiles.map((p) => p.requisitionId));
  if (clash.length) return { ok: false, error: "Both records already have a profile on the same requisition, so they cannot be joined without losing one of them. Remove the duplicate profile first." };

  const side = (c: typeof target): MergeSide => ({ id: c.id, ...detailsOf(c), consentAt: c.consentAt, consentMethod: c.consentMethod, doNotSubmit: c.doNotSubmit, doNotSubmitReason: c.doNotSubmitReason });
  const plan = planMerge(side(target), side(source));
  const merged = { ...detailsOf(target), ...plan.details };
  await db.$transaction(async (tx) => {
    await tx.profile.updateMany({ where: { candidateId: source.id }, data: { candidateId: target.id } });
    await tx.candidateNote.updateMany({ where: { candidateId: source.id }, data: { candidateId: target.id } });
    await tx.candidate.update({
      where: { id: target.id },
      data: {
        ...plan.details,
        ...keysOf(merged),
        ...(plan.consentFromSource ? { consentMethod: source.consentMethod, consentAt: source.consentAt, consentNote: source.consentNote, consentById: source.consentById } : {}),
        ...(plan.doNotSubmit ? { doNotSubmit: true, doNotSubmitReason: plan.doNotSubmit.reason, doNotSubmitAt: source.doNotSubmitAt, doNotSubmitById: source.doNotSubmitById } : {}),
      },
    });
    await tx.candidate.update({ where: { id: target.id }, data: { education: union(target.education, source.education, 12), employers: union(target.employers, source.employers, 20) } });
    await tx.candidateNote.create({ data: { candidateId: target.id, authorId: ctx.userId, body: `Merged in a duplicate record: ${source.name}${source.phone ? `, ${source.phone}` : ""}${source.email ? `, ${source.email}` : ""}.` } });
    await tx.candidate.delete({ where: { id: source.id } });
  });
  await audit(ctx.consultancyId, ctx.userId, "candidate.merge", "Candidate", target.id, { removed: source.id, removedName: source.name });
  return { ok: true };
}

// ---- Suggest from pool (T6.6) -----------------------------------------------------------------------------

export interface PoolSuggestion extends Suggestion<{ id: string; name: string; currentCompany: string | null; location: string | null; experienceYears: number | null; expectedCtc: number | null; noticeDays: number | null; skills: string[]; doNotSubmit: boolean; consented: boolean }> {}

/** Candidates in the pool who fit this requisition and are not already on it. */
export async function suggestFromPool(ctx: Ctx, req: { id: string; skills: string[]; location: string | null; experienceMin: number | null; experienceMax: number | null; noticeMaxDays: number | null; budgetMax: number | null }, limit = 8): Promise<PoolSuggestion[]> {
  const keys = skillKeys(req.skills);
  const or: Prisma.CandidateWhereInput[] = [
    ...(keys.length ? [{ skillKeys: { hasSome: keys } }] : []),
    ...(req.location ? req.location.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2).slice(0, 4).map((w) => ({ location: { contains: w, mode: "insensitive" as const } })) : []),
  ];
  if (or.length === 0) return [];
  const [rows, onIt] = await Promise.all([
    db.candidate.findMany({ where: { consultancyId: ctx.consultancyId, doNotSubmit: false, OR: or }, take: 400, orderBy: { createdAt: "desc" } }),
    db.profile.findMany({ where: { requisitionId: req.id, candidateId: { not: null } }, select: { candidateId: true } }),
  ]);
  // Someone already on this requisition under another record (same phone or email) is the same person: leave them out too.
  const onItIds = onIt.map((p) => p.candidateId!);
  const there = onItIds.length ? await db.candidate.findMany({ where: { id: { in: onItIds } }, select: { phoneKey: true, emailKey: true } }) : [];
  const phones = new Set(there.map((t) => t.phoneKey).filter((k): k is string => !!k));
  const emails = new Set(there.map((t) => t.emailKey).filter((k): k is string => !!k));
  const sameAsOnIt = (c: { phoneKey: string | null; emailKey: string | null }): boolean => (!!c.phoneKey && phones.has(c.phoneKey)) || (!!c.emailKey && emails.has(c.emailKey));
  const pool = rows.filter((c) => !sameAsOnIt(c)).map((c) => ({ id: c.id, name: c.name, currentCompany: c.currentCompany, location: c.location, experienceYears: c.experienceYears === null ? null : Number(c.experienceYears), expectedCtc: c.expectedCtc, noticeDays: c.noticeDays, skills: c.skills, doNotSubmit: c.doNotSubmit, consented: !!c.consentAt }));
  return suggest(req, pool, new Set(onIt.map((p) => p.candidateId!)), limit);
}

// ---- Import (T6.7) ------------------------------------------------------------------------------------------

export interface ImportResult { created: number; skippedDuplicates: number; errors: number; total: number }

/** Keys of every candidate in the pool, so an import can recognise people already there. */
export async function loadExistingKeys(consultancyId: string) {
  const rows = await db.candidate.findMany({ where: { consultancyId }, select: { id: true, phoneKey: true, emailKey: true } });
  const phone = new Map<string, string>();
  const email = new Map<string, string>();
  for (const r of rows) {
    if (r.phoneKey) phone.set(r.phoneKey, r.id);
    if (r.emailKey) email.set(r.emailKey, r.id);
  }
  return { phone, email };
}

export function previewImport(rows: string[][], mapping: Mapping, existing: Awaited<ReturnType<typeof loadExistingKeys>>): ImportPlan {
  return planImport(rows, mapping, existing);
}

/** Creates the candidates, with the consent the person attested to, and keeps the outcome on the import for the report. */
export async function runImport(ctx: Ctx, importId: string, mapping: Mapping, consent: { method: ConsentMethod; at: Date; note: string | null }): Promise<{ ok: true; result: ImportResult } | { ok: false; error: string }> {
  const imp = await db.candidateImport.findFirst({ where: { id: importId, consultancyId: ctx.consultancyId } });
  if (!imp) return { ok: false, error: "That import was not found." };
  if (imp.status === "DONE") return { ok: false, error: "This file has already been imported." };
  const rows = imp.rows as string[][];
  const headers = imp.headers as string[];
  const plan = planImport(rows, mapping, await loadExistingKeys(ctx.consultancyId));

  // Claim the import first, so a double click cannot create everyone twice.
  const claim = await db.candidateImport.updateMany({ where: { id: imp.id, status: "MAPPING" }, data: { status: "DONE", mapping: mapping as Prisma.InputJsonValue } });
  if (claim.count !== 1) return { ok: false, error: "This file is already being imported." };

  const result: ImportResult = { created: plan.toCreate.length, skippedDuplicates: plan.duplicates.length, errors: plan.errors.length, total: plan.toCreate.length + plan.duplicates.length + plan.errors.length };
  try {
    for (let i = 0; i < plan.toCreate.length; i += 500) {
      await db.candidate.createMany({
        data: plan.toCreate.slice(i, i + 500).map(({ details }) => ({ ...details, ...keysOf(details), consultancyId: ctx.consultancyId, source: "IMPORT" as const, createdById: ctx.userId, consentMethod: consent.method, consentAt: consent.at, consentNote: consent.note, consentById: ctx.userId })),
      });
    }
  } catch (e) {
    await db.candidateImport.update({ where: { id: imp.id }, data: { status: "MAPPING" } });
    throw e;
  }
  // The sheet's rows are other people's personal data: once the import has run they are not kept. Only the report of skipped rows stays, for a while.
  await db.candidateImport.update({ where: { id: imp.id }, data: { rows: [], result: { ...result, report: reportRows(headers, plan) } as Prisma.InputJsonValue } });
  await audit(ctx.consultancyId, ctx.userId, "candidate.import", "CandidateImport", imp.id, { ...result, consent: consent.method });
  return { ok: true, result };
}
