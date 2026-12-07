// Analytics (T23), database side. Every query starts from the client scope, so a consultant sees numbers only for clients assigned to them.
// Each section returns typed numbers for the charts and `tables`, the same figures as rows, used for the table view and the CSV export.
import type { PrismaClient } from "@prisma/client";
import { clientScope, type Ctx } from "@/lib/auth/context";
import { balanceOf, ageingReport, AGEING_BUCKETS, AGEING_LABEL, type AgeingReport } from "@/lib/invoicing/rules";
import { settlementOf } from "@/lib/invoicing/service";
import { add, emptyTally, monthOf, onTimeRate, outcomeOf, type Tally } from "@/lib/compliance/tracking";
import { STAGE_LABEL, type Stage } from "@/lib/requisition/stages";
import { istToday } from "@/lib/time";
import {
  FUNNEL, REQ_AGE_BUCKETS, REQ_AGE_LABEL, WEEKDAYS, average, daysToFill, fillSummary, funnelOf, hoursOf, hrNumbers, leaveByMonth, leaveByType, leaveByWeekday, moneyByClient,
  monthName, monthsIn, pct, pctText, performanceBy, profitability, reqAgeing, rupeesOf,
  type Funnel, type HrNumbers, type LeaveRow, type MoneyRow, type PersonRow, type ProfitRow, type Range, type ReqAgeBucket,
} from "./rules";

type Db = PrismaClient;

export interface Table { id: string; title: string; header: string[]; rows: Array<Array<string | number | null>> }
export interface Filters { range: Range; clientId?: string | null }

const CAP = 5000;

async function scopedClients(db: Db, ctx: Ctx, f: Filters) {
  return db.client.findMany({ where: { ...clientScope(ctx), ...(f.clientId ? { id: f.clientId } : {}) }, select: { id: true, name: true, timeBudgetMinutes: true }, orderBy: { name: "asc" } });
}

// ---- hiring (T23.1 to T23.3) -----------------------------------------------------------------------------------------

export interface ClientHiringRow { clientId: string; client: string; openReqs: number; pendingReview: number; filled: number; avgDaysToFill: number | null; oldestOpenDays: number | null; submitted: number; joined: number }
export interface Hiring {
  funnel: Funnel;
  fill: { filled: number; average: number | null; median: number | null; fastest: number | null; slowest: number | null };
  ageing: Record<ReqAgeBucket, number>;
  openReqs: number; pendingReview: number;
  perClient: ClientHiringRow[];
  perRequisition: Array<{ id: string; title: string; client: string; status: string; ageDays: number; funnel: Funnel }>;
  byRecruiter: PersonRow[];
  bySource: PersonRow[];
  tables: Table[];
}

export async function hiringReport(db: Db, ctx: Ctx, f: Filters, now = new Date()): Promise<Hiring> {
  const clients = await scopedClients(db, ctx, f);
  const ids = clients.map((c) => c.id);
  const today = istToday(now);

  const [reqs, openReqs] = await Promise.all([
    // Requisitions raised in the range, with what happened to each profile.
    db.requisition.findMany({
      where: { clientId: { in: ids }, createdAt: { gte: f.range.from, lt: f.range.to } },
      select: { id: true, title: true, clientId: true, status: true, source: true, createdAt: true, profiles: { select: { id: true, stage: true, stageChangedAt: true, events: { select: { toStage: true, actorId: true, at: true }, orderBy: { at: "asc" } } } } },
      orderBy: { createdAt: "desc" }, take: CAP,
    }),
    db.requisition.findMany({ where: { clientId: { in: ids }, status: "OPEN" }, select: { id: true, clientId: true, createdAt: true, profiles: { where: { stage: "SUBMITTED" }, select: { id: true } } }, take: CAP }),
  ]);

  const names = new Map(clients.map((c) => [c.id, c.name]));
  const userIds = new Set<string>();
  const view = reqs.map((r) => {
    const profiles = r.profiles.map((p) => {
      const history = p.events.map((e) => e.toStage as Stage);
      const first = p.events[0];
      if (first?.actorId) userIds.add(first.actorId);
      const joinedAt = p.events.find((e) => e.toStage === "JOINED")?.at ?? (p.stage === "JOINED" ? p.stageChangedAt : null);
      return { stage: p.stage as Stage, history, recruiterId: first?.actorId ?? null, joinedAt };
    });
    const firstJoinedAt = profiles.map((p) => p.joinedAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    return { ...r, profiles, firstJoinedAt };
  });
  const users = userIds.size ? await db.user.findMany({ where: { id: { in: [...userIds] }, consultancyId: ctx.consultancyId }, select: { id: true, name: true } }) : [];
  const userName = new Map(users.map((u) => [u.id, u.name]));

  const all = view.flatMap((r) => r.profiles.map((p) => ({ ...p, source: r.source })));
  const funnel = funnelOf(all);
  const fill = fillSummary(view.map((r) => ({ id: r.id, title: r.title, createdAt: r.createdAt, firstJoinedAt: r.firstJoinedAt })));
  const ageing = reqAgeing(openReqs.map((r) => r.createdAt), today);
  const pendingReview = openReqs.reduce((n, r) => n + r.profiles.length, 0);

  const perClient = clients.map((c): ClientHiringRow => {
    const mine = view.filter((r) => r.clientId === c.id);
    const open = openReqs.filter((r) => r.clientId === c.id);
    const days = mine.filter((r) => r.firstJoinedAt).map((r) => daysToFill(r.createdAt, r.firstJoinedAt!));
    const fn = funnelOf(mine.flatMap((r) => r.profiles));
    return {
      clientId: c.id, client: c.name, openReqs: open.length, pendingReview: open.reduce((n, r) => n + r.profiles.length, 0), filled: days.length, avgDaysToFill: average(days),
      oldestOpenDays: open.length ? Math.max(...open.map((r) => Math.floor((today.getTime() - r.createdAt.getTime()) / 86_400_000))) : null, submitted: fn.rows[0]!.count, joined: fn.rows[FUNNEL.length - 1]!.count,
    };
  });

  const perRequisition = view.slice(0, 100).map((r) => ({ id: r.id, title: r.title, client: names.get(r.clientId) ?? "", status: r.status, ageDays: Math.floor((today.getTime() - r.createdAt.getTime()) / 86_400_000), funnel: funnelOf(r.profiles) }));

  const byRecruiter = performanceBy(all.map((p) => ({ key: p.recruiterId ?? "none", label: p.recruiterId ? userName.get(p.recruiterId) ?? "Former team member" : "Not recorded", stage: p.stage, history: p.history })));
  const bySource = performanceBy(all.map((p) => ({ key: p.source, label: p.source === "PORTAL" ? "Raised by the client in the portal" : "Raised by the consultancy", stage: p.stage, history: p.history })));

  const personRows = (rows: PersonRow[]) => rows.map((r) => [r.label, r.submitted, r.interviewed, r.offered, r.placed, pctText(r.placedPct)]);
  const personHead = ["Name", "Submitted", "Reached interview", "Offered", "Joined", "Joined of submitted"];
  const tables: Table[] = [
    { id: "client", title: "Per client", header: ["Client", "Open requisitions", "Profiles waiting for review", "Requisitions filled in range", "Average days to fill", "Oldest open requisition (days)", "Submitted", "Joined"], rows: perClient.map((c) => [c.client, c.openReqs, c.pendingReview, c.filled, c.avgDaysToFill, c.oldestOpenDays, c.submitted, c.joined]) },
    { id: "funnel", title: "Hiring funnel", header: ["Step", "Profiles", "Of the step before", "Of all submitted"], rows: [...funnel.rows.map((r) => [r.label, r.count, pctText(r.stepPct), pctText(r.overallPct)]), ["Rejected (at any step)", funnel.rejected, "", pctText(pct(funnel.rejected, funnel.total))]] },
    { id: "requisition", title: "Funnel per requisition", header: ["Requisition", "Client", "Status", "Age (days)", ...FUNNEL.map((s) => STAGE_LABEL[s]), "Rejected"], rows: perRequisition.map((r) => [r.title, r.client, r.status, r.ageDays, ...r.funnel.rows.map((x) => x.count), r.funnel.rejected]) },
    { id: "ageing", title: "Open requisitions by age", header: ["Age", "Open requisitions"], rows: REQ_AGE_BUCKETS.map((b) => [REQ_AGE_LABEL[b], ageing[b]]) },
    { id: "recruiter", title: "By who submitted the profile", header: personHead, rows: personRows(byRecruiter) },
    { id: "source", title: "By where the requisition came from", header: personHead, rows: personRows(bySource) },
  ];
  return { funnel, fill, ageing, openReqs: openReqs.length, pendingReview, perClient, perRequisition, byRecruiter, bySource, tables };
}

// ---- business (T23.4, T23.5) ------------------------------------------------------------------------------------------

export interface Business {
  money: MoneyRow[];
  receivables: AgeingReport;
  months: Array<{ ym: string; label: string; invoicedPaise: number; collectedPaise: number }>;
  profit: ProfitRow[];
  totals: { invoicedPaise: number; collectedPaise: number; outstandingPaise: number; overduePaise: number; minutes: number };
  tables: Table[];
}

export async function businessReport(db: Db, ctx: Ctx, f: Filters, now = new Date(), opts: { time: boolean } = { time: true }): Promise<Business> {
  const clients = await scopedClients(db, ctx, f);
  const ids = clients.map((c) => c.id);
  const today = istToday(now);
  const [invoices, payments, entries] = await Promise.all([
    db.invoice.findMany({
      where: { clientId: { in: ids }, consultancyId: ctx.consultancyId, status: { notIn: ["DRAFT", "VOID"] }, OR: [{ issueDate: { gte: f.range.from, lt: f.range.to } }, { status: { in: ["SENT", "PARTIALLY_PAID"] } }] },
      select: { clientId: true, number: true, status: true, issueDate: true, dueDate: true, subtotalPaise: true, totalPaise: true, tdsPaise: true, payments: { select: { amountPaise: true } }, creditNotes: { select: { totalPaise: true } }, client: { select: { name: true } } },
      take: CAP,
    }),
    db.payment.findMany({ where: { invoice: { clientId: { in: ids }, consultancyId: ctx.consultancyId }, paidAt: { gte: f.range.from, lt: f.range.to } }, select: { amountPaise: true, paidAt: true, invoice: { select: { clientId: true } } }, take: CAP }),
    opts.time ? db.timeEntry.findMany({ where: { startedAt: { gte: f.range.from, lt: f.range.to }, endedAt: { not: null }, task: { clientId: { in: ids } } }, select: { minutes: true, billable: true, task: { select: { clientId: true } } }, take: 20000 }) : Promise.resolve([]),
  ]);

  const rows = invoices.map((i) => ({ clientId: i.clientId, clientName: i.client.name, status: i.status, issueDate: i.issueDate, dueDate: i.dueDate, subtotalPaise: i.subtotalPaise, balancePaise: balanceOf(settlementOf(i)) }));
  const money = moneyByClient(clients, rows, payments.map((p) => ({ clientId: p.invoice.clientId, amountPaise: p.amountPaise, paidAt: p.paidAt })), f.range, today);
  const receivables = ageingReport(rows.filter((r) => r.status === "SENT" || r.status === "PARTIALLY_PAID"), today);

  const months = monthsIn(f.range).map((ym) => ({ ym, label: monthName(ym), invoicedPaise: 0, collectedPaise: 0 }));
  const slot = new Map(months.map((m) => [m.ym, m]));
  for (const i of rows) if (i.issueDate >= f.range.from && i.issueDate < f.range.to) { const m = slot.get(monthOf(i.issueDate)); if (m) m.invoicedPaise += i.subtotalPaise; }
  for (const p of payments) { const m = slot.get(monthOf(p.paidAt)); if (m) m.collectedPaise += p.amountPaise; }

  const revenue = new Map(money.map((m) => [m.clientId, m.invoicedPaise]));
  const minutes = new Map<string, { minutes: number; billable: number }>();
  for (const e of entries) { const t = minutes.get(e.task.clientId) ?? { minutes: 0, billable: 0 }; t.minutes += e.minutes; if (e.billable) t.billable += e.minutes; minutes.set(e.task.clientId, t); }
  const profit = profitability(clients, revenue, minutes);

  const totals = {
    invoicedPaise: money.reduce((n, m) => n + m.invoicedPaise, 0), collectedPaise: money.reduce((n, m) => n + m.collectedPaise, 0),
    outstandingPaise: money.reduce((n, m) => n + m.outstandingPaise, 0), overduePaise: money.reduce((n, m) => n + m.overduePaise, 0), minutes: profit.reduce((n, p) => n + p.minutes, 0),
  };
  const tables: Table[] = [
    { id: "revenue", title: "Revenue and receivables per client", header: ["Client", "Invoiced before GST (₹)", "Collected (₹)", "Outstanding now (₹)", "Overdue now (₹)", "Overdue invoices"], rows: money.map((m) => [m.client, rupeesOf(m.invoicedPaise), rupeesOf(m.collectedPaise), rupeesOf(m.outstandingPaise), rupeesOf(m.overduePaise), m.overdueCount]) },
    { id: "months", title: "By month", header: ["Month", "Invoiced before GST (₹)", "Collected (₹)"], rows: months.map((m) => [m.label, rupeesOf(m.invoicedPaise), rupeesOf(m.collectedPaise)]) },
    { id: "ageing", title: "Receivables by age (now)", header: ["Client", ...AGEING_BUCKETS.map((b) => `${AGEING_LABEL[b]} (₹)`), "Total (₹)"], rows: receivables.rows.map((r) => [r.client, ...AGEING_BUCKETS.map((b) => rupeesOf(r.buckets[b])), rupeesOf(r.total)]) },
    ...(opts.time ? [{ id: "profit", title: "Revenue against tracked hours", header: ["Client", "Invoiced before GST (₹)", "Hours tracked", "Billable hours", "Revenue per tracked hour (₹)", "Monthly hours budget"], rows: profit.map((p) => [p.client, rupeesOf(p.revenuePaise), hoursOf(p.minutes), hoursOf(p.billableMinutes), p.perHourPaise === null ? null : rupeesOf(p.perHourPaise), p.budgetMinutes === null ? null : hoursOf(p.budgetMinutes)]) }] : []),
  ];
  return { money, receivables, months, profit, totals, tables };
}

// ---- compliance (T23.6) ------------------------------------------------------------------------------------------------

export interface Compliance {
  overall: Tally & { rate: number | null };
  perClient: Array<{ clientId: string; client: string; tally: Tally; rate: number | null }>;
  perKind: Array<{ kind: string; tally: Tally; rate: number | null }>;
  months: Array<{ ym: string; label: string; rate: number | null; decided: number }>;
  tables: Table[];
}

export async function complianceReport(db: Db, ctx: Ctx, f: Filters, now = new Date()): Promise<Compliance> {
  const clients = await scopedClients(db, ctx, f);
  const ids = clients.map((c) => c.id);
  const today = istToday(now);
  const tasks = await db.task.findMany({
    where: { clientId: { in: ids }, consultancyId: ctx.consultancyId, complianceKind: { not: null }, dueDate: { gte: f.range.from, lt: f.range.to } },
    select: { clientId: true, complianceKind: true, status: true, dueDate: true, filedOn: true, completedAt: true }, take: CAP,
  });
  const overall = emptyTally();
  const byClient = new Map<string, Tally>(clients.map((c) => [c.id, emptyTally()]));
  const byKind = new Map<string, Tally>();
  const monthsList = monthsIn(f.range);
  const byMonth = new Map<string, Tally>(monthsList.map((m) => [m, emptyTally()]));
  for (const t of tasks) {
    const { outcome } = outcomeOf(t, today);
    add(overall, outcome);
    add(byClient.get(t.clientId) ?? emptyTally(), outcome);
    const k = byKind.get(t.complianceKind!) ?? emptyTally(); add(k, outcome); byKind.set(t.complianceKind!, k);
    const m = byMonth.get(monthOf(t.dueDate)); if (m) add(m, outcome);
  }
  const perClient = clients.map((c) => ({ clientId: c.id, client: c.name, tally: byClient.get(c.id)!, rate: onTimeRate(byClient.get(c.id)!) })).sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || a.client.localeCompare(b.client));
  const perKind = [...byKind.entries()].map(([kind, tally]) => ({ kind, tally, rate: onTimeRate(tally) })).sort((a, b) => a.kind.localeCompare(b.kind));
  const months = monthsList.map((ym) => { const t = byMonth.get(ym)!; return { ym, label: monthName(ym), rate: onTimeRate(t), decided: t.onTime + t.late + t.overdue }; });
  const row = (label: string, t: Tally) => [label, t.onTime, t.late, t.overdue, t.open, pctText(onTimeRate(t))];
  const head = ["", "Filed on time", "Filed late", "Overdue, not filed", "Not due yet", "On-time rate"];
  const tables: Table[] = [
    { id: "client", title: "On-time rate per client", header: ["Client", ...head.slice(1)], rows: perClient.map((c) => row(c.client, c.tally)) },
    { id: "kind", title: "By filing", header: ["Filing", ...head.slice(1)], rows: perKind.map((k) => row(k.kind, k.tally)) },
    { id: "months", title: "By month due", header: ["Month", "Decided filings", "On-time rate"], rows: months.map((m) => [m.label, m.decided, pctText(m.rate)]) },
  ];
  return { overall: { ...overall, rate: onTimeRate(overall) }, perClient, perKind, months, tables };
}

// ---- HR (T23.7) ------------------------------------------------------------------------------------------------------------

export interface Hr {
  numbers: HrNumbers;
  perClient: Array<{ clientId: string; client: string } & HrNumbers>;
  byType: LeaveRow[];
  leaveMonths: Array<{ ym: string; label: string; days: number }>;
  byWeekday: number[];
  totalLeaveDays: number;
  tables: Table[];
}

export async function hrReport(db: Db, ctx: Ctx, f: Filters, opts: { leave: boolean } = { leave: true }): Promise<Hr> {
  const clients = await scopedClients(db, ctx, f);
  const ids = clients.map((c) => c.id);
  const [emps, leave] = await Promise.all([
    db.employee.findMany({ where: { clientId: { in: ids }, archivedAt: null }, select: { clientId: true, joinedOn: true, exitedOn: true }, take: 20000 }),
    opts.leave ? db.leaveRequest.findMany({ where: { clientId: { in: ids }, status: "APPROVED", fromDate: { gte: f.range.from, lt: f.range.to } }, select: { fromDate: true, days: true, leaveType: { select: { name: true } } }, take: 20000 }) : Promise.resolve([]),
  ]);
  const numbers = hrNumbers(emps, f.range);
  const perClient = clients.map((c) => ({ clientId: c.id, client: c.name, ...hrNumbers(emps.filter((e) => e.clientId === c.id), f.range) }));
  const reqs = leave.map((l) => ({ type: l.leaveType.name, from: l.fromDate, days: Number(l.days) }));
  const byType = leaveByType(reqs);
  const months = monthsIn(f.range);
  const perMonth = leaveByMonth(reqs, months);
  const leaveMonths = months.map((ym, i) => ({ ym, label: monthName(ym), days: perMonth[i]! }));
  const byWeekday = leaveByWeekday(reqs);
  const totalLeaveDays = Math.round(reqs.reduce((n, r) => n + r.days, 0) * 100) / 100;
  const tables: Table[] = [
    { id: "client", title: "Headcount and movement per client", header: ["Client", "Headcount at start", "Joiners", "Leavers", "Headcount now", "Attrition (% of average headcount)"], rows: perClient.map((c) => [c.client, c.headcountStart, c.joiners, c.leavers, c.headcountNow, c.attritionPct]) },
    ...(opts.leave ? [
      { id: "leave-type", title: "Approved leave by type", header: ["Leave type", "Days", "Requests"], rows: byType.map((r) => [r.label, r.days, r.requests]) },
      { id: "leave-month", title: "Approved leave by month it starts", header: ["Month", "Days"], rows: leaveMonths.map((m) => [m.label, m.days]) },
      { id: "leave-weekday", title: "Approved leave by weekday of the first day", header: ["Weekday", "Requests"], rows: WEEKDAYS.map((w, i) => [w, byWeekday[i]!]) },
    ] : []),
  ];
  return { numbers, perClient, byType, leaveMonths, byWeekday, totalLeaveDays, tables };
}

