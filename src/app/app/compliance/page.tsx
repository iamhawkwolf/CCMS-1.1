import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { FILING_KINDS } from "@/lib/compliance/rules";
import { add, emptyTally, lastMonths, monthOf, onTimeRate, outcomeOf, type Outcome, type Tally } from "@/lib/compliance/tracking";
import { moduleOn } from "@/lib/hr/gate";
import { istToday } from "@/lib/time";
import { taskWhere } from "@/lib/tasks/service";
import { ComplianceTabs } from "@/components/compliance-tabs";
import { ModuleOff } from "@/components/people-tabs";
import { Badge, Card, Empty, PageHeader, Stat, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Compliance" };

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

export default async function CompliancePage({ searchParams }: { searchParams: Promise<{ months?: string; client?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "compliance_calendar"))) return <ModuleOff name="The compliance calendar" />;
  const sp = await searchParams;
  const n = [6, 12].includes(Number(sp.months)) ? Number(sp.months) : 6;
  const today = istToday(new Date());
  const months = lastMonths(today, n);
  const from = new Date(`${months[0]}-01T00:00:00Z`);
  const to = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));

  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const only = clients.find((c) => c.id === sp.client);
  const tasks = await db.task.findMany({
    where: taskWhere(ctx, { complianceKind: { in: [...FILING_KINDS] }, dueDate: { gte: from, lte: to }, ...(only ? { clientId: only.id } : {}) }),
    select: { id: true, title: true, clientId: true, dueDate: true, status: true, filedOn: true, completedAt: true, complianceKind: true },
    orderBy: { dueDate: "asc" },
  });

  const grid = new Map<string, Map<string, Tally>>(); // client -> month -> tally
  const total = emptyTally();
  const lateList: Array<{ id: string; title: string; clientId: string; dueDate: Date; outcome: Outcome; daysLate: number }> = [];
  for (const t of tasks) {
    const o = outcomeOf(t, today);
    const byMonth = grid.get(t.clientId) ?? new Map<string, Tally>();
    const cell = byMonth.get(monthOf(t.dueDate)) ?? emptyTally();
    add(cell, o.outcome); add(total, o.outcome);
    byMonth.set(monthOf(t.dueDate), cell);
    grid.set(t.clientId, byMonth);
    if (o.outcome === "late" || o.outcome === "overdue") lateList.push({ id: t.id, title: t.title, clientId: t.clientId, dueDate: t.dueDate, outcome: o.outcome, daysLate: o.daysLate });
  }
  lateList.sort((a, b) => b.daysLate - a.daysLate);
  const name = new Map(clients.map((c) => [c.id, c.name]));
  const rate = onTimeRate(total);
  const rows = clients.filter((c) => grid.has(c.id));

  return (
    <>
      <PageHeader eyebrow="Compliance" title="Filed on time or late" />
      <ComplianceTabs active="tracking" />

      <form method="get" className="mb-5 flex flex-wrap items-end gap-3" aria-label="Filter">
        <label className="field"><span>Client</span><select className="input" name="client" defaultValue={sp.client ?? ""}><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field"><span>Months</span><select className="input" name="months" defaultValue={String(n)}><option value="6">Last 6</option><option value="12">Last 12</option></select></label>
        <button className="btn btn-sm" type="submit">Show</button>
      </form>

      {tasks.length === 0 ? <Empty title="No filings in this period" hint="Filings appear here once a client has registrations (PF, ESI, PT, TDS or LWF numbers) and the compliance calendar is on." /> : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-4">
            <Stat label="On time" value={rate === null ? "-" : `${rate}%`} tone={rate === null || rate >= 90 ? "green" : rate >= 70 ? "blue" : "red"} hint="of filings decided so far" />
            <Stat label="Filed on time" value={total.onTime} tone="green" />
            <Stat label="Filed late" value={total.late} tone={total.late ? "red" : "green"} />
            <Stat label="Overdue, not filed" value={total.overdue} tone={total.overdue ? "red" : "green"} hint={`${total.open} still to come this month`} />
          </div>

          <Card className="overflow-x-auto !p-2">
            <table className="table">
              <thead><tr><th>Client</th>{months.map((m) => <th key={m}>{monthName(m)}</th>)}<th>On time</th></tr></thead>
              <tbody>
                {rows.map((c) => {
                  const byMonth = grid.get(c.id)!;
                  const sum = emptyTally();
                  for (const t of byMonth.values()) { sum.onTime += t.onTime; sum.late += t.late; sum.overdue += t.overdue; sum.open += t.open; }
                  const r = onTimeRate(sum);
                  return (
                    <tr key={c.id}>
                      <td><Link className="font-semibold hover:underline" href={`/app/compliance?client=${c.id}&months=${n}`}>{c.name}</Link></td>
                      {months.map((m) => {
                        const t = byMonth.get(m);
                        return (
                          <td key={m} className="whitespace-nowrap text-xs">
                            {!t ? <span className="faint">-</span> : (
                              <span className="flex flex-wrap gap-1">
                                {t.onTime > 0 && <Badge tone="green">{t.onTime} on time</Badge>}
                                {t.late > 0 && <Badge tone="red">{t.late} late</Badge>}
                                {t.overdue > 0 && <Badge tone="red">{t.overdue} overdue</Badge>}
                                {t.open > 0 && <Badge tone="dim">{t.open} open</Badge>}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="num">{r === null ? "-" : `${r}%`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          <p className="faint mt-2 text-xs">Months are the month a filing falls due. A filing counts as on time when it was filed on or before its due date (the date entered when it was marked filed).</p>

          {lateList.length > 0 && (
            <Card className="mt-6 overflow-x-auto !p-2">
              <h2 className="h-section px-3 pt-3">Late and overdue</h2>
              <table className="table">
                <thead><tr><th>Filing</th><th>Client</th><th>Due</th><th>How late</th></tr></thead>
                <tbody>
                  {lateList.slice(0, 40).map((l) => (
                    <tr key={l.id}>
                      <td><Link className="hover:underline" href={`/app/tasks/${l.id}`}>{l.title}</Link></td>
                      <td>{name.get(l.clientId)}</td><td>{fmtDate(l.dueDate)}</td>
                      <td><Badge tone="red">{l.outcome === "overdue" ? `Overdue ${l.daysLate}d` : `Filed ${l.daysLate}d late`}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </>
  );
}
