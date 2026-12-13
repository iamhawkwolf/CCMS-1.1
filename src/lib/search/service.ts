// Search, export, saved filters and the activity timeline, database side (T26). Everything starts from the client scope, so a consultant
// only ever finds, exports or sees the history of what belongs to clients assigned to them. Candidates and requisitions are read here, never changed.
import type { Prisma, PrismaClient } from "@prisma/client";
import { clientScope, type Ctx } from "@/lib/auth/context";
import { balanceOf } from "@/lib/invoicing/rules";
import { invoiceWhere, settlementOf } from "@/lib/invoicing/service";
import { taskWhere, type Result } from "@/lib/tasks/service";
import { STAGE_LABEL, type Stage } from "@/lib/requisition/stages";
import type { FeatureKey } from "@/lib/features/registry";
import { isFeatureOn } from "@/lib/features/server";
import { istDateKey } from "@/lib/time";
import {
  MAX_SAVED_PER_SCOPE, checkFilterName, cleanFilterQuery, parseQuery, rupees, type ExportKind, type Query, type SavedScope,
} from "./rules";

type Db = PrismaClient;

// ---- search --------------------------------------------------------------------------------------------------------

export interface Hit { id: string; title: string; sub: string; href: string }
export interface Group { key: string; label: string; hits: Hit[]; more: boolean }

const has = (text: string): { contains: string; mode: "insensitive" } => ({ contains: text, mode: "insensitive" });

/** One box over clients, candidates, requisitions, employees, invoices and tasks. A phone number finds the person whatever way it was written. */
export async function searchAll(db: Db, ctx: Ctx, raw: string, limit = 6): Promise<{ query: Query; groups: Group[] }> {
  const q = parseQuery(raw);
  if (!q.ok) return { query: q, groups: [] };
  const take = limit + 1;
  const on = async (key: FeatureKey) => isFeatureOn(key, ctx.consultancyId, ctx.plan);
  const [reqOn, empOn, invOn] = await Promise.all([on("requisition_tracker"), on("staff_profiles"), on("invoicing")]);
  const phone = q.phoneLike && q.tail ? q.tail : null;
  const scope = clientScope(ctx);

  const [clients, profiles, pool, reqs, employees, invoices, tasks] = await Promise.all([
    db.client.findMany({
      where: { ...scope, OR: [{ name: has(q.text) }, { gstin: has(q.text) }, { contacts: { some: { OR: [{ name: has(q.text) }, { email: has(q.text) }, { phone: { contains: phone ?? q.text } }] } } }] },
      select: { id: true, name: true, state: true, active: true }, orderBy: { name: "asc" }, take,
    }),
    reqOn ? db.profile.findMany({
      where: { requisition: { consultancyId: ctx.consultancyId, client: scope }, OR: [{ name: has(q.text) }, { email: has(q.text) }, { currentCompany: has(q.text) }, ...(phone ? [{ phoneKey: { contains: phone } }] : [{ phone: { contains: q.text } }]) ] },
      select: { id: true, name: true, phone: true, stage: true, requisitionId: true, requisition: { select: { title: true, client: { select: { name: true } } } } }, orderBy: { name: "asc" }, take,
    }) : Promise.resolve([]),
    // The candidate pool itself: by name, email, phone, employer, city or a skill, whether or not the person is on a requisition.
    reqOn ? db.candidate.findMany({
      where: { consultancyId: ctx.consultancyId, OR: [{ name: has(q.text) }, { email: has(q.text) }, { currentCompany: has(q.text) }, { location: has(q.text) }, { skillKeys: { has: q.text.toLowerCase() } }, ...(phone ? [{ phoneKey: { contains: phone } }] : [])] },
      select: { id: true, name: true, currentCompany: true, location: true, skills: true }, orderBy: { name: "asc" }, take,
    }) : Promise.resolve([]),
    reqOn ? db.requisition.findMany({
      where: { consultancyId: ctx.consultancyId, client: scope, OR: [{ title: has(q.text) }, { client: { name: has(q.text) } }] },
      select: { id: true, title: true, status: true, client: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take,
    }) : Promise.resolve([]),
    empOn ? db.employee.findMany({
      where: { client: scope, OR: [{ name: has(q.text) }, { empCode: has(q.text) }, { email: has(q.text) }, { phone: { contains: phone ?? q.text } }] },
      select: { id: true, name: true, empCode: true, designation: true, status: true, client: { select: { name: true } } }, orderBy: { name: "asc" }, take,
    }) : Promise.resolve([]),
    invOn ? db.invoice.findMany({
      where: invoiceWhere(ctx, { OR: [{ number: has(q.text) }, { client: { name: has(q.text) } }] }),
      select: { id: true, number: true, status: true, totalPaise: true, client: { select: { name: true } } }, orderBy: { issueDate: "desc" }, take,
    }) : Promise.resolve([]),
    db.task.findMany({
      where: taskWhere(ctx, { title: has(q.text) }),
      select: { id: true, title: true, status: true, client: { select: { name: true } } }, orderBy: { dueDate: "asc" }, take,
    }),
  ]);

  const cut = <T, H>(rows: T[], map: (r: T) => H): { hits: H[]; more: boolean } => ({ hits: rows.slice(0, limit).map(map), more: rows.length > limit });
  const label = (s: string) => s.toLowerCase().replace(/_/g, " ");
  const groups: Group[] = [
    { key: "clients", label: "Clients", ...cut(clients, (c): Hit => ({ id: c.id, title: c.name, sub: `${c.state}${c.active ? "" : " · inactive"}`, href: `/app/clients/${c.id}` })) },
    { key: "candidates", label: "Candidates", ...cut(profiles, (p): Hit => ({ id: p.id, title: p.name, sub: `${STAGE_LABEL[p.stage as Stage] ?? label(p.stage)} · ${p.requisition.title} · ${p.requisition.client.name}${p.phone ? ` · ${p.phone}` : ""}`, href: `/app/requisitions/${p.requisitionId}` })) },
    { key: "pool", label: "Candidate pool", ...cut(pool, (c): Hit => ({ id: c.id, title: c.name, sub: [c.currentCompany, c.location, c.skills.slice(0, 3).join(", ")].filter(Boolean).join(" · "), href: `/app/candidates/${c.id}` })) },
    { key: "requisitions", label: "Requisitions", ...cut(reqs, (r): Hit => ({ id: r.id, title: r.title, sub: `${r.client.name} · ${label(r.status)}`, href: `/app/requisitions/${r.id}` })) },
    { key: "employees", label: "Employees", ...cut(employees, (e): Hit => ({ id: e.id, title: e.name, sub: [e.empCode, e.designation, e.client.name, label(e.status)].filter(Boolean).join(" · "), href: `/app/employees/${e.id}` })) },
    { key: "invoices", label: "Invoices", ...cut(invoices, (i): Hit => ({ id: i.id, title: i.number, sub: `${i.client.name} · ${label(i.status)}`, href: `/app/invoices/${i.id}` })) },
    { key: "tasks", label: "Tasks", ...cut(tasks, (t): Hit => ({ id: t.id, title: t.title, sub: `${t.client.name} · ${label(t.status)}`, href: `/app/tasks/${t.id}` })) },
  ];
  return { query: q, groups: groups.filter((g) => g.hits.length > 0) };
}

// ---- export ----------------------------------------------------------------------------------------------------------

export interface ExportFilters { clientId?: string; from?: string | null; to?: string | null }
export interface Sheet { header: string[]; rows: Array<Array<string | number | null>> }

const FEATURE_OF: Partial<Record<ExportKind, FeatureKey>> = { invoices: "invoicing", employees: "staff_profiles", time: "time_tracking", candidates: "requisition_tracker", requisitions: "requisition_tracker" };
const day = (d: Date | null | undefined): string => (d ? d.toISOString().slice(0, 10) : "");
const range = (field: string, f: ExportFilters, shift = 0): Record<string, { gte?: Date; lt?: Date }> | Record<string, never> => {
  const from = f.from ? new Date(new Date(`${f.from}T00:00:00Z`).getTime() - shift) : undefined;
  const to = f.to ? new Date(new Date(`${f.to}T00:00:00Z`).getTime() + 86_400_000 - shift) : undefined;
  return from || to ? { [field]: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {};
};
const MAX_ROWS = 20_000;

/** The rows of a list for a spreadsheet, for what this person may see. Returns an error when the module is switched off. */
export async function exportSheet(db: Db, ctx: Ctx, kind: ExportKind, f: ExportFilters = {}): Promise<Result<{ sheet: Sheet; truncated: boolean }>> {
  const feature = FEATURE_OF[kind];
  if (feature && !(await isFeatureOn(feature, ctx.consultancyId, ctx.plan))) return { ok: false, error: "That module is switched off for this account" };
  const scope = clientScope(ctx);
  const byClient = f.clientId ? { clientId: f.clientId } : {};
  let sheet: Sheet;
  let n = 0;

  switch (kind) {
    case "invoices": {
      const rows = await db.invoice.findMany({
        where: invoiceWhere(ctx, { ...byClient, ...range("issueDate", f) as Prisma.InvoiceWhereInput }), orderBy: { issueDate: "desc" }, take: MAX_ROWS + 1,
        include: { client: { select: { name: true, gstin: true } }, payments: { select: { amountPaise: true } }, creditNotes: { select: { totalPaise: true } } },
      });
      n = rows.length;
      sheet = {
        header: ["Number", "Client", "Client GSTIN", "Status", "Issued", "Due", "Place of supply", "Subtotal", "CGST", "SGST", "IGST", "Total", "Credit notes", "TDS deducted", "Received", "Balance due"],
        rows: rows.slice(0, MAX_ROWS).map((i) => {
          const s = settlementOf(i);
          return [i.number, i.client.name, i.client.gstin, i.status.toLowerCase().replace(/_/g, " "), day(i.issueDate), day(i.dueDate), i.placeOfSupply, rupees(i.subtotalPaise), rupees(i.cgstPaise), rupees(i.sgstPaise), rupees(i.igstPaise), rupees(i.totalPaise), rupees(s.creditedPaise), rupees(i.tdsPaise), rupees(s.paidPaise), i.status === "VOID" || i.status === "DRAFT" ? 0 : rupees(balanceOf(s))];
        }),
      };
      break;
    }
    case "tasks": {
      const rows = await db.task.findMany({
        where: taskWhere(ctx, { ...byClient, ...range("dueDate", f) as Prisma.TaskWhereInput }), orderBy: { dueDate: "asc" }, take: MAX_ROWS + 1,
        include: { client: { select: { name: true } }, assignee: { select: { name: true } }, timeEntries: { select: { minutes: true } } },
      });
      n = rows.length;
      sheet = {
        header: ["Task", "Client", "Status", "Due", "Owner", "Kind", "Period", "Filed on", "Completed", "Budget hours", "Tracked hours"],
        rows: rows.slice(0, MAX_ROWS).map((t) => [t.title, t.client.name, t.status.toLowerCase().replace(/_/g, " "), day(t.dueDate), t.assignee?.name ?? "", t.complianceKind ?? "", t.period ?? "", day(t.filedOn), day(t.completedAt), t.budgetMinutes ? rupees(t.budgetMinutes * 100 / 60) : "", rupees(t.timeEntries.reduce((a, e) => a + e.minutes, 0) * 100 / 60)]),
      };
      break;
    }
    case "clients": {
      const rows = await db.client.findMany({ where: { ...scope, ...(f.clientId ? { id: f.clientId } : {}) }, orderBy: { name: "asc" }, take: MAX_ROWS + 1, include: { contacts: { orderBy: { isPrimary: "desc" }, take: 1 } } });
      n = rows.length;
      sheet = {
        header: ["Name", "GSTIN", "State", "Active", "PF number", "ESI number", "PT number", "TAN", "LWF number", "Main contact", "Contact phone", "Contact email"],
        rows: rows.slice(0, MAX_ROWS).map((c) => [c.name, c.gstin, c.state, c.active ? "yes" : "no", c.pfNumber, c.esiNumber, c.ptNumber, c.tan, c.lwfNumber, c.contacts[0]?.name ?? "", c.contacts[0]?.phone ?? "", c.contacts[0]?.email ?? ""]),
      };
      break;
    }
    case "employees": {
      const rows = await db.employee.findMany({ where: { client: scope, ...byClient }, orderBy: [{ client: { name: "asc" } }, { name: "asc" }], take: MAX_ROWS + 1, include: { client: { select: { name: true } } } });
      n = rows.length;
      sheet = {
        header: ["Code", "Name", "Client", "Designation", "Department", "Location", "Status", "Joined", "Exited", "Phone", "Email"],
        rows: rows.slice(0, MAX_ROWS).map((e) => [e.empCode, e.name, e.client.name, e.designation, e.department, e.location, e.status.toLowerCase().replace(/_/g, " "), day(e.joinedOn), day(e.exitedOn), e.phone, e.email]),
      };
      break;
    }
    case "time": {
      const rows = await db.timeEntry.findMany({
        where: { endedAt: { not: null }, task: taskWhere(ctx, byClient), ...range("startedAt", f, 330 * 60_000) as Prisma.TimeEntryWhereInput }, orderBy: { startedAt: "desc" }, take: MAX_ROWS + 1,
        include: { user: { select: { name: true } }, task: { select: { title: true, client: { select: { name: true } } } } },
      });
      n = rows.length;
      sheet = {
        header: ["Day", "Person", "Client", "Task", "Minutes", "Hours", "Billable", "How", "Note", "On invoice"],
        rows: rows.slice(0, MAX_ROWS).map((e) => [istDateKey(e.startedAt), e.user.name, e.task.client.name, e.task.title, e.minutes, Math.round((e.minutes / 60) * 100) / 100, e.billable ? "yes" : "no", e.source === "MANUAL" ? "typed in" : "timer", e.note, e.invoiceId ? "yes" : "no"]),
      };
      break;
    }
    case "candidates": {
      const rows = await db.profile.findMany({
        where: { requisition: { consultancyId: ctx.consultancyId, client: scope, ...byClient } }, orderBy: { name: "asc" }, take: MAX_ROWS + 1,
        select: { name: true, phone: true, email: true, currentCompany: true, experienceYears: true, noticeDays: true, stage: true, requisition: { select: { title: true, client: { select: { name: true } } } } },
      });
      n = rows.length;
      sheet = {
        header: ["Name", "Phone", "Email", "Requisition", "Client", "Stage", "Current company", "Experience (years)", "Notice (days)"],
        rows: rows.slice(0, MAX_ROWS).map((p) => [p.name, p.phone, p.email, p.requisition.title, p.requisition.client.name, STAGE_LABEL[p.stage as Stage] ?? p.stage, p.currentCompany, p.experienceYears === null ? "" : Number(p.experienceYears), p.noticeDays]),
      };
      break;
    }
    case "requisitions": {
      const rows = await db.requisition.findMany({ where: { consultancyId: ctx.consultancyId, client: scope, ...byClient }, orderBy: { createdAt: "desc" }, take: MAX_ROWS + 1, include: { client: { select: { name: true } }, _count: { select: { profiles: true } } } });
      n = rows.length;
      sheet = {
        header: ["Title", "Client", "Openings", "Status", "Deadline", "Created", "Profiles"],
        rows: rows.slice(0, MAX_ROWS).map((r) => [r.title, r.client.name, r.openings, r.status.toLowerCase().replace(/_/g, " "), day(r.deadline), day(r.createdAt), r._count.profiles]),
      };
      break;
    }
  }
  return { ok: true, sheet, truncated: n > MAX_ROWS };
}

// ---- saved filters ------------------------------------------------------------------------------------------------

export const savedFilters = (db: Db, ctx: Ctx, scope: SavedScope) => db.savedFilter.findMany({ where: { consultancyId: ctx.consultancyId, userId: ctx.userId, scope }, orderBy: { name: "asc" } });

/** Saves (or updates, when the name is already used) the filters a list was opened with. */
export async function saveFilter(db: Db, ctx: Ctx, scope: SavedScope, name: string, rawQuery: string): Promise<Result> {
  const bad = checkFilterName(name);
  if (bad) return { ok: false, error: bad };
  const query = cleanFilterQuery(rawQuery);
  if (!query) return { ok: false, error: "Choose some filters first, then save the view" };
  const n = name.trim().replace(/\s+/g, " ");
  const count = await db.savedFilter.count({ where: { userId: ctx.userId, scope } });
  const exists = await db.savedFilter.findUnique({ where: { userId_scope_name: { userId: ctx.userId, scope, name: n } }, select: { id: true } });
  if (!exists && count >= MAX_SAVED_PER_SCOPE) return { ok: false, error: `You can keep ${MAX_SAVED_PER_SCOPE} saved views here. Remove one first.` };
  await db.savedFilter.upsert({ where: { userId_scope_name: { userId: ctx.userId, scope, name: n } }, create: { consultancyId: ctx.consultancyId, userId: ctx.userId, scope, name: n, query }, update: { query } });
  return { ok: true };
}

export async function deleteFilter(db: Db, ctx: Ctx, id: string): Promise<Result> {
  const r = await db.savedFilter.deleteMany({ where: { id, userId: ctx.userId, consultancyId: ctx.consultancyId } });
  return r.count ? { ok: true } : { ok: false, error: "Saved view not found" };
}

// ---- the activity timeline -----------------------------------------------------------------------------------------

export interface Activity { id: string; at: Date; who: string; action: string; meta: unknown }

/** The audit trail of one record, newest first. The caller has already loaded the record through the client scope. */
export async function activityFor(db: Db, ctx: Ctx, entity: string, entityId: string, limit = 30): Promise<Activity[]> {
  const rows = await db.auditLog.findMany({ where: { consultancyId: ctx.consultancyId, entity, entityId }, orderBy: { at: "desc" }, take: limit });
  const ids = [...new Set(rows.map((r) => r.userId).filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const name = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({ id: r.id, at: r.at, who: r.userId ? (name.get(r.userId) ?? "Someone") : "The system", action: r.action, meta: r.meta }));
}
