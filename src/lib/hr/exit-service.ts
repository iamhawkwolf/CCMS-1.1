// Exit and full and final, database side (T17). Everything goes through employeeFor / clientScope, so a consultant only
// reaches exits at the clients assigned to them.
import type { PrismaClient } from "@prisma/client";
import { clientScope, type Ctx } from "@/lib/auth/context";
import { ensureStarters, generateDocument } from "@/lib/docs/service";
import { getStore } from "@/lib/storage";
import { istToday } from "@/lib/time";
import { storeNewDoc } from "@/lib/vault/service";
import { daysBetween, isoDate } from "./dates";
import { DEFAULT_ASSETS, DEFAULT_HANDOVER, noticeServed, parseExit, parseInterview, attrition, monthlyMovement, reasonCounts, type ExitScope, type Span } from "./exit";
import { computeFnf, parseFnfForm, readInputs, type FnfInputs } from "./fnf";
import { balancesFor } from "./leave-service";
import { dueFrom, type TemplateItem } from "./onboarding";
import { employeeFor, type Result } from "./service";

type Db = PrismaClient;

export const exitScope = (ctx: Ctx) => ({ employee: { client: clientScope(ctx) } });

async function caseFor(db: Db, ctx: Ctx, exitId: string) {
  return db.exitCase.findFirst({ where: { id: exitId, ...exitScope(ctx) }, include: { fnf: true, employee: { select: { id: true, clientId: true, name: true, empCode: true, designation: true, department: true, joinedOn: true, status: true, noticeDays: true, phone: true, email: true } } } });
}
export type ExitFull = NonNullable<Awaited<ReturnType<typeof caseFor>>>;

/** The case to show for a person: the open one, otherwise the most recent. */
export async function currentExit(db: Db, ctx: Ctx, employeeId: string): Promise<ExitFull | null> {
  const open = await db.exitCase.findFirst({ where: { employeeId, state: "OPEN", ...exitScope(ctx) }, select: { id: true } });
  if (open) return caseFor(db, ctx, open.id);
  const last = await db.exitCase.findFirst({ where: { employeeId, state: { not: "WITHDRAWN" }, ...exitScope(ctx) }, orderBy: { createdAt: "desc" }, select: { id: true } });
  return last ? caseFor(db, ctx, last.id) : null;
}

const seedItems = (employeeId: string, scope: ExitScope, items: readonly TemplateItem[], lwd: Date) =>
  items.map((i, n) => ({ employeeId, scope, category: i.category, title: i.title, owner: i.owner, dueOn: dueFrom(lwd, i.offsetDays), sortOrder: n }));

export async function startExit(db: Db, ctx: Ctx, employeeId: string, raw: Parameters<typeof parseExit>[0], now = new Date()): Promise<Result<{ id: string }>> {
  const e = await employeeFor(db, ctx, employeeId);
  if (!e) return { ok: false, error: "Employee not found" };
  if (e.status === "EXITED") return { ok: false, error: "This person has already left" };
  if (await db.exitCase.findFirst({ where: { employeeId, state: "OPEN" }, select: { id: true } })) return { ok: false, error: "An exit is already open for this person" };
  const p = parseExit(raw, e.noticeDays, istToday(now));
  if (!p.ok) return p;
  const d = p.data;
  if (e.joinedOn && d.noticeGivenOn.getTime() < e.joinedOn.getTime()) return { ok: false, error: "The notice date is before the joining date" };
  const c = await db.exitCase.create({ data: { employeeId, clientId: e.clientId, kind: d.kind, noticeGivenOn: d.noticeGivenOn, lastWorkingOn: d.lastWorkingOn, noticeDays: d.noticeDays, reason: d.reason, reasonCategory: d.reasonCategory, createdById: ctx.userId, createdAt: now } });
  // Handover and asset lists, with due dates counted back from the last working day.
  await db.checklistItem.createMany({ data: [...seedItems(employeeId, "EXIT_HANDOVER", DEFAULT_HANDOVER, d.lastWorkingOn), ...seedItems(employeeId, "EXIT_ASSET", DEFAULT_ASSETS, d.lastWorkingOn)] });
  await db.employee.update({ where: { id: employeeId }, data: { status: "ON_NOTICE" } });
  return { ok: true, id: c.id };
}

export async function updateExit(db: Db, ctx: Ctx, exitId: string, raw: Parameters<typeof parseExit>[0], now = new Date()): Promise<Result> {
  const c = await caseFor(db, ctx, exitId);
  if (!c) return { ok: false, error: "Exit not found" };
  if (c.state !== "OPEN") return { ok: false, error: "This exit is closed" };
  if (c.fnf?.status === "APPROVED") return { ok: false, error: "The full and final sheet is approved. Reopen it before changing dates." };
  const p = parseExit(raw, c.noticeDays, istToday(now));
  if (!p.ok) return p;
  const d = p.data;
  await db.exitCase.update({ where: { id: exitId }, data: { kind: d.kind, noticeGivenOn: d.noticeGivenOn, lastWorkingOn: d.lastWorkingOn, noticeDays: d.noticeDays, reason: d.reason, reasonCategory: d.reasonCategory } });
  const shift = daysBetween(c.lastWorkingOn, d.lastWorkingOn);
  if (shift !== 0) {
    const open = await db.checklistItem.findMany({ where: { employeeId: c.employeeId, scope: { in: ["EXIT_HANDOVER", "EXIT_ASSET"] }, doneAt: null, dueOn: { not: null } }, select: { id: true, dueOn: true } });
    for (const i of open) await db.checklistItem.update({ where: { id: i.id }, data: { dueOn: new Date(i.dueOn!.getTime() + shift * 86_400_000) } });
  }
  // Changed dates change the notice figures, so a draft sheet is recalculated with them.
  if (c.fnf) await refreshDraft(db, ctx, exitId, ctx.userId);
  return { ok: true };
}

async function refreshDraft(db: Db, ctx: Ctx, exitId: string, userId: string): Promise<void> {
  const c = await caseFor(db, ctx, exitId);
  const old = readInputs(c?.fnf?.inputs);
  if (!c || !c.fnf || c.fnf.status !== "DRAFT" || !old) return;
  const inputs: FnfInputs = { ...old, exitKind: c.kind, joinedOn: c.employee.joinedOn ? isoDate(c.employee.joinedOn) : null, lastWorkingOn: isoDate(c.lastWorkingOn), noticeRequiredDays: c.noticeDays, noticeServedDays: noticeServed(c.noticeGivenOn, c.lastWorkingOn) };
  const r = computeFnf(inputs);
  await db.fnfSheet.update({ where: { exitId }, data: { inputs: inputs as never, lines: r.lines as never, net: r.net, updatedById: userId } });
}

export async function withdrawExit(db: Db, ctx: Ctx, exitId: string, now = new Date()): Promise<Result<{ employeeId: string }>> {
  const c = await caseFor(db, ctx, exitId);
  if (!c) return { ok: false, error: "Exit not found" };
  if (c.state !== "OPEN") return { ok: false, error: "This exit is already closed" };
  const claimed = await db.exitCase.updateMany({ where: { id: exitId, state: "OPEN" }, data: { state: "WITHDRAWN", withdrawnAt: now } });
  if (claimed.count !== 1) return { ok: false, error: "That exit just changed. Reload the page." };
  await db.checklistItem.deleteMany({ where: { employeeId: c.employeeId, scope: { in: ["EXIT_HANDOVER", "EXIT_ASSET"] } } });
  await db.employee.update({ where: { id: c.employeeId }, data: { status: "ACTIVE" } });
  return { ok: true, employeeId: c.employeeId };
}

export async function saveInterview(db: Db, ctx: Ctx, exitId: string, raw: Record<string, string>, now = new Date()): Promise<Result> {
  const c = await caseFor(db, ctx, exitId);
  if (!c) return { ok: false, error: "Exit not found" };
  if (c.state === "WITHDRAWN") return { ok: false, error: "This exit was withdrawn" };
  const p = parseInterview(raw);
  if (!p.ok) return p;
  await db.exitCase.update({ where: { id: exitId }, data: { interview: p.data, interviewedOn: now, interviewedById: ctx.userId, ...(p.data.mainReason && !c.reasonCategory ? { reasonCategory: p.data.mainReason } : {}) } });
  return { ok: true };
}

// ── Full and final ───────────────────────────────────────────────────────────

/** First figures for a new worksheet. Pay is typed by the consultant from the client's payroll; it is never read from the (admin-only) CTC. */
export async function fnfDefaults(db: Db, ctx: Ctx, c: ExitFull, leaveOn: boolean, now = new Date()): Promise<FnfInputs> {
  let encashDays = 0;
  if (leaveOn) {
    try {
      const bal = await balancesFor(db, c.employee, istToday(now));
      const earned = bal.find((b) => b.paid && (b.code.toUpperCase() === "EL" || /earned|privilege/i.test(b.name)));
      encashDays = earned ? Math.max(0, Math.floor(earned.balance * 2) / 2) : 0;
    } catch { encashDays = 0; }
  }
  return {
    exitKind: c.kind, joinedOn: c.employee.joinedOn ? isoDate(c.employee.joinedOn) : null, lastWorkingOn: isoDate(c.lastWorkingOn), monthlyGross: 0, monthlyBasic: 0, monthDays: 30, encashBasisDays: 26,
    unpaidSalaryDays: 0, encashDays, noticeRequiredDays: c.noticeDays, noticeServedDays: noticeServed(c.noticeGivenOn, c.lastWorkingOn), noticeWaivedDays: 0, noticePayInLieuDays: 0,
    bonus: 0, otherEarnings: 0, reimbursements: 0, advanceRecovery: 0, assetRecovery: 0, otherDeductions: 0, tds: 0, gratuityApplies: true, deathOrDisability: false, count240: false,
  };
}

export async function saveFnf(db: Db, ctx: Ctx, exitId: string, raw: Record<string, string>): Promise<Result<{ net: number }>> {
  const c = await caseFor(db, ctx, exitId);
  if (!c) return { ok: false, error: "Exit not found" };
  if (c.state === "WITHDRAWN") return { ok: false, error: "This exit was withdrawn" };
  if (c.fnf?.status === "APPROVED") return { ok: false, error: "This sheet is approved. Reopen it to change it." };
  const base = { exitKind: c.kind, joinedOn: c.employee.joinedOn ? isoDate(c.employee.joinedOn) : null, lastWorkingOn: isoDate(c.lastWorkingOn) } as const;
  const p = parseFnfForm(raw, base);
  if (!p.ok) return p;
  if (p.inputs.monthlyGross === 0 && p.inputs.monthlyBasic === 0 && (p.inputs.unpaidSalaryDays > 0 || p.inputs.encashDays > 0 || p.inputs.noticePayInLieuDays > 0 || p.inputs.noticeRequiredDays > p.inputs.noticeServedDays)) {
    return { ok: false, error: "Enter the monthly gross and basic pay: days of pay and encashment are worked out from them" };
  }
  const r = computeFnf(p.inputs);
  const note = (raw.note ?? "").replace(/\s+/g, " ").trim().slice(0, 400) || null;
  const data = { inputs: p.inputs as never, lines: r.lines as never, net: r.net, note, updatedById: ctx.userId };
  await db.fnfSheet.upsert({ where: { exitId }, create: { exitId, ...data }, update: data });
  return { ok: true, net: r.net };
}

export async function approveFnf(db: Db, ctx: Ctx, exitId: string, now = new Date()): Promise<Result> {
  const c = await caseFor(db, ctx, exitId);
  if (!c?.fnf) return { ok: false, error: "Save the worksheet first" };
  if (c.fnf.status === "APPROVED") return { ok: false, error: "Already approved" };
  const inputs = readInputs(c.fnf.inputs);
  if (!inputs || (inputs.monthlyGross === 0 && inputs.monthlyBasic === 0)) return { ok: false, error: "Enter the monthly pay before approving" };
  const claimed = await db.fnfSheet.updateMany({ where: { exitId, status: "DRAFT" }, data: { status: "APPROVED", approvedAt: now, approvedById: ctx.userId } });
  return claimed.count === 1 ? { ok: true } : { ok: false, error: "That sheet just changed. Reload the page." };
}

export async function reopenFnf(db: Db, ctx: Ctx, exitId: string): Promise<Result> {
  const c = await caseFor(db, ctx, exitId);
  if (!c?.fnf) return { ok: false, error: "No worksheet yet" };
  if (c.state === "COMPLETED") return { ok: false, error: "The exit is complete and the person is archived, so the sheet stays as approved" };
  await db.fnfSheet.update({ where: { exitId }, data: { status: "DRAFT", approvedAt: null, approvedById: null } });
  return { ok: true };
}

// ── Completing the exit ──────────────────────────────────────────────────────

/** Archives the person: status Exited, the exit date set, open leave and links closed. Documents and records are kept. */
export async function completeExit(db: Db, ctx: Ctx, exitId: string, withoutFnf: boolean, now = new Date()): Promise<Result<{ employeeId: string }>> {
  const c = await caseFor(db, ctx, exitId);
  if (!c) return { ok: false, error: "Exit not found" };
  if (c.state !== "OPEN") return { ok: false, error: "This exit is already closed" };
  const today = istToday(now);
  if (c.lastWorkingOn.getTime() > today.getTime()) return { ok: false, error: `The last working day is ${isoDate(c.lastWorkingOn)}. Complete the exit on or after that day, or change the date.` };
  if (c.fnf?.status !== "APPROVED" && !withoutFnf) return { ok: false, error: "The full and final sheet is not approved. Approve it, or tick that you are completing without it." };
  const claimed = await db.exitCase.updateMany({ where: { id: exitId, state: "OPEN" }, data: { state: "COMPLETED", completedAt: now, completedById: ctx.userId } });
  if (claimed.count !== 1) return { ok: false, error: "That exit just changed. Reload the page." };
  await db.$transaction([
    db.employee.update({ where: { id: c.employeeId }, data: { status: "EXITED", exitedOn: c.lastWorkingOn, archivedAt: now } }),
    db.leaveRequest.updateMany({ where: { employeeId: c.employeeId, status: "PENDING" }, data: { status: "CANCELLED", decidedAt: now, decisionNote: "Employee left" } }),
    db.leaveLink.updateMany({ where: { employeeId: c.employeeId, revokedAt: null }, data: { revokedAt: now } }),
    db.docRequest.updateMany({ where: { employeeId: c.employeeId, completedAt: null, revokedAt: null }, data: { revokedAt: now } }),
  ]);
  return { ok: true, employeeId: c.employeeId };
}

// ── Letters (T4 templates) ───────────────────────────────────────────────────

export type LetterKind = "RELIEVING" | "EXPERIENCE";
export interface MadeLetter { kind: LetterKind; docId: string; vaultDocId: string | null; madeAt: string }

export const readLetters = (json: unknown): MadeLetter[] => (Array.isArray(json) ? (json as MadeLetter[]).filter((l) => l && typeof l.docId === "string" && (l.kind === "RELIEVING" || l.kind === "EXPERIENCE")) : []);

/** Makes the relieving or experience letter from the consultancy's own template and files a copy under the person in the vault. */
export async function makeLetter(db: Db, ctx: Ctx, exitId: string, kind: LetterKind, refNo: string, toVault: boolean, now = new Date()): Promise<Result<{ docId: string }>> {
  const c = await caseFor(db, ctx, exitId);
  if (!c) return { ok: false, error: "Exit not found" };
  if (c.state === "WITHDRAWN") return { ok: false, error: "This exit was withdrawn" };
  let template = await db.docTemplate.findFirst({ where: { consultancyId: ctx.consultancyId, kind, archivedAt: null }, orderBy: { createdAt: "asc" } });
  if (!template) {
    await ensureStarters(db, ctx.consultancyId, ctx.userId);
    template = await db.docTemplate.findFirst({ where: { consultancyId: ctx.consultancyId, kind, archivedAt: null }, orderBy: { createdAt: "asc" } });
  }
  if (!template) return { ok: false, error: `There is no ${kind === "RELIEVING" ? "relieving" : "experience"} letter template. Add one under Templates.` };
  const e = c.employee;
  const values: Record<string, string> = {
    "employee.name": e.name, "employee.id": e.empCode ?? "N/A", "employee.designation": e.designation ?? "", "employee.department": e.department ?? "",
    "employee.joiningDate": e.joinedOn ? isoDate(e.joinedOn) : "", "employee.lastWorkingDate": isoDate(c.lastWorkingOn), "employee.resignationDate": isoDate(c.noticeGivenOn),
    "letter.date": isoDate(istToday(now)), "letter.refNo": refNo.trim().slice(0, 40),
  };
  const res = await generateDocument(db, { consultancyId: ctx.consultancyId, userId: ctx.userId }, { clientId: e.clientId, templateId: template.id, values, now });
  if (!res.ok) return { ok: false, error: res.error ?? `The letter needs: ${Object.entries(res.errors).map(([k, v]) => `${k} (${v})`).join(", ")}. Fill these on the staff record or the template.` };
  let vaultDocId: string | null = null;
  if (toVault) {
    try {
      const doc = await db.generatedDoc.findUniqueOrThrow({ where: { id: res.id }, select: { fileKey: true, fileName: true, title: true } });
      const bytes = await getStore().get(doc.fileKey);
      if (!bytes) throw new Error("the letter file could not be read back");
      const stored = await storeNewDoc(db, { consultancyId: ctx.consultancyId, clientId: e.clientId, employeeId: e.id, category: "LETTER", title: `${doc.title}: ${e.name}`, createdById: ctx.userId, file: { name: doc.fileName.endsWith(".pdf") ? doc.fileName : `${doc.fileName}.pdf`, bytes: new Uint8Array(bytes) } });
      if (stored.ok) vaultDocId = stored.id;
    } catch (err) {
      console.warn("[exit] letter was made but could not be filed in the vault:", err instanceof Error ? err.message : err);
    }
  }
  const letters = [...readLetters(c.letters), { kind, docId: res.id, vaultDocId, madeAt: now.toISOString() }];
  await db.exitCase.update({ where: { id: exitId }, data: { letters: letters as never } });
  return { ok: true, docId: res.id };
}

// ── Attrition (T17.8) ────────────────────────────────────────────────────────

/** Spans of everyone in scope, for the attrition numbers here and the reports later (T23). People marked Exited with no exit date are left out: they cannot be placed in time. */
export async function spansFor(db: Db, ctx: Ctx, clientId?: string | null): Promise<Array<Span & { clientId: string }>> {
  const where = { client: clientScope(ctx), ...(clientId ? { clientId } : {}) };
  const [people, cases] = await Promise.all([
    db.employee.findMany({ where, select: { id: true, clientId: true, joinedOn: true, exitedOn: true, status: true } }),
    db.exitCase.findMany({ where: { state: "COMPLETED", employee: where }, select: { employeeId: true, reasonCategory: true } }),
  ]);
  const reason = new Map(cases.map((c) => [c.employeeId, c.reasonCategory]));
  return people.filter((p) => !(p.status === "EXITED" && !p.exitedOn)).map((p) => ({ clientId: p.clientId, joinedOn: p.joinedOn, exitedOn: p.exitedOn, reason: reason.get(p.id) ?? null }));
}

export async function attritionOverview(db: Db, ctx: Ctx, today: Date, clientId?: string | null) {
  const spans = await spansFor(db, ctx, clientId);
  const from = new Date(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), today.getUTCDate() + 1)), to = today;
  const lastYear = spans.filter((s) => s.exitedOn && s.exitedOn.getTime() >= from.getTime() && s.exitedOn.getTime() <= to.getTime());
  const clientIds = [...new Set(spans.map((s) => s.clientId))];
  return { overall: attrition(spans, from, to), monthly: monthlyMovement(spans, today, 12), reasons: reasonCounts(lastYear), perClient: clientIds.map((id) => ({ clientId: id, ...attrition(spans.filter((s) => s.clientId === id), from, to) })) };
}
