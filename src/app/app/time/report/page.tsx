import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { moduleOn } from "@/lib/hr/gate";
import { istToday } from "@/lib/time";
import { addMonths, budgetStatus, budgetWords, clientReport, formatHours, formatMinutes, monthKey, monthRange, parseMonth } from "@/lib/timetrack/rules";
import { reportEntries } from "@/lib/timetrack/service";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { TimeTabs } from "@/components/time-tabs";
import { Badge, Card, Empty, Field, PageHeader, Stat } from "@/components/ui";
import { clientBudgetAction } from "../actions";

export const metadata: Metadata = { title: "Time by client" };

export default async function TimeReportPage({ searchParams }: { searchParams: Promise<{ month?: string; client?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "time_tracking"))) return <ModuleOff name="Time tracking" />;
  const sp = await searchParams;
  const now = new Date();
  const first = parseMonth(sp.month) ?? parseMonth(istToday(now).toISOString().slice(0, 7))!;
  const range = monthRange(first);
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, select: { id: true, name: true, timeBudgetMinutes: true }, orderBy: { name: "asc" } });
  const clientId = clients.some((c) => c.id === sp.client) ? sp.client : undefined;
  const rows = clientReport(await reportEntries(db, ctx, range.from, range.to, clientId));
  const budgetOf = new Map(clients.map((c) => [c.id, c.timeBudgetMinutes]));
  const total = rows.reduce((n, r) => n + r.total, 0), billable = rows.reduce((n, r) => n + r.billable, 0), unbilled = rows.reduce((n, r) => n + r.unbilled, 0);
  const q = (m: Date) => `/app/time/report?month=${monthKey(m)}${clientId ? `&client=${clientId}` : ""}`;

  return (
    <>
      <PageHeader eyebrow="Time" title="Time by client" />
      <TimeTabs active="report" />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <Link className="btn btn-sm" href={q(addMonths(first, -1))}>← Earlier</Link>
        <strong>{first.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })}</strong>
        <Link className="btn btn-sm" href={q(addMonths(first, 1))}>Later →</Link>
        <form className="ml-auto flex items-center gap-2" action="/app/time/report">
          <input type="hidden" name="month" value={monthKey(first)} />
          <select className="input" name="client" defaultValue={clientId ?? ""} aria-label="Client"><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <button className="btn btn-sm" type="submit">Show</button>
        </form>
      </div>

      <div className="mb-5 grid max-w-3xl gap-3 sm:grid-cols-3">
        <Stat label="Tracked" value={formatMinutes(total)} hint={`${formatHours(total)} hours`} />
        <Stat label="Billable" value={formatMinutes(billable)} tone="green" />
        <Stat label="Billable, not invoiced" value={formatMinutes(unbilled)} tone={unbilled ? "red" : "dim"} hint="Ready for an hourly invoice" />
      </div>

      {rows.length === 0 ? <Empty title="No time tracked this month" hint="Start a timer on a task, or add time worked earlier." /> : (
        <div className="grid max-w-5xl gap-4">
          {rows.map((r) => {
            const s = budgetStatus(r.total, budgetOf.get(r.clientId));
            return (
              <Card key={r.clientId}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="h-section"><Link className="hover:underline" href={`/app/clients/${r.clientId}`}>{r.client}</Link></h2>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <strong>{formatMinutes(r.total)}</strong><span className="dim">{formatHours(r.billable)} h billable</span>
                    {r.nonBillable > 0 && <span className="dim">· {formatMinutes(r.nonBillable)} not billable</span>}
                    {r.unbilled > 0 && <Badge tone="blue">{formatMinutes(r.unbilled)} not invoiced</Badge>}
                  </div>
                </div>
                {s && <p className="mt-2"><Badge tone={s.level === "ok" ? "green" : "red"}>{budgetWords(s, "Month's hours")}</Badge></p>}
                <table className="table mt-3">
                  <thead><tr><th>Task</th><th>Total</th><th>Billable</th></tr></thead>
                  <tbody>{r.tasks.map((t) => <tr key={t.taskId}><td><Link className="hover:underline" href={`/app/tasks/${t.taskId}`}>{t.title}</Link></td><td>{formatMinutes(t.total)}</td><td>{formatMinutes(t.billable)}</td></tr>)}</tbody>
                </table>
                <p className="faint mt-2 text-xs">{r.people.map((p) => `${p.name} ${formatMinutes(p.minutes)}`).join(" · ")}</p>
              </Card>
            );
          })}
        </div>
      )}

      {ctx.role === "ADMIN" && clients.length > 0 && (
        <Card className="mt-6 max-w-5xl">
          <h2 className="h-section mb-1">Monthly hours budget</h2>
          <p className="dim mb-3 text-sm">Staff are warned when a client&apos;s tracked time reaches 80% of its hours for the month, and again when it goes over. Leave blank for no budget.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {clients.map((c) => (
              <ActionForm key={c.id} action={clientBudgetAction.bind(null, c.id)} submit="Save" small>
                <Field label={c.name} hint="Hours per month, like 40"><input className="input" name="hours" inputMode="decimal" defaultValue={c.timeBudgetMinutes ? String(c.timeBudgetMinutes / 60) : ""} /></Field>
              </ActionForm>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}
