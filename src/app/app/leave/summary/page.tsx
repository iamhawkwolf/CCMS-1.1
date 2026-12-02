import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { moduleOn } from "@/lib/hr/gate";
import { utcDate } from "@/lib/hr/dates";
import { monthKey, parseMonth } from "@/lib/hr/leave";
import { summaryData } from "@/lib/hr/leave-service";
import { istToday } from "@/lib/time";
import { LeaveTabs } from "@/components/leave-tabs";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { Card, Empty, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Leave summary" };

const monthLabel = (d: Date): string => d.toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function LeaveSummary({ searchParams }: { searchParams: Promise<{ client?: string; month?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "leave"))) return <ModuleOff name="Leave and holidays" />;
  const sp = await searchParams;
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const chosen = clients.find((c) => c.id === sp.client) ?? clients[0];
  const today = istToday(new Date());
  const month = parseMonth(sp.month) ?? utcDate(today.getUTCFullYear(), today.getUTCMonth() + 1, 1);
  const data = chosen ? await summaryData(db, ctx, chosen.id, month, today) : null;
  const q = (m: string) => `/app/leave/summary?client=${chosen?.id ?? ""}&month=${m}`;
  const prev = monthKey(utcDate(month.getUTCFullYear(), month.getUTCMonth(), 1)), next = monthKey(utcDate(month.getUTCFullYear(), month.getUTCMonth() + 2, 1));
  const paidTypes = data?.types.filter((t) => t.active) ?? [];
  const totals = new Map<string, number>();
  if (data) for (const byType of data.usage.values()) for (const [t, d] of byType) totals.set(t, Math.round(((totals.get(t) ?? 0) + d) * 100) / 100);

  return (
    <>
      <PageHeader eyebrow="People" title="Monthly leave summary" />
      <PeopleTabs ctx={ctx} active="leave" />
      <LeaveTabs active="summary" client={chosen?.id} />
      {!chosen || !data ? <Empty title="No clients yet" hint="Add a client first." /> : (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <form className="flex items-center gap-2" action="/app/leave/summary">
              <select className="input" style={{ maxWidth: "16rem" }} name="client" defaultValue={chosen.id} aria-label="Client">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <input type="hidden" name="month" value={monthKey(month)} />
              <button className="btn btn-sm" type="submit">Show</button>
            </form>
            <div className="flex items-center gap-2"><Link className="btn btn-sm" href={q(prev)}>Earlier</Link><strong>{monthLabel(month)}</strong><Link className="btn btn-sm" href={q(next)}>Later</Link><a className="btn btn-sm" href={`/app/leave/summary/csv?client=${chosen.id}&month=${monthKey(month)}`}>Download CSV</a></div>
          </div>
          {data.employees.length === 0 || paidTypes.length === 0 ? <p className="faint text-sm">{data.employees.length === 0 ? "No employees yet." : <>No leave types yet. <Link className="underline" href={`/app/leave/policy?client=${chosen.id}`}>Set up the leave policy</Link>.</>}</p> : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr><th rowSpan={2}>Employee</th>{paidTypes.map((t) => <th key={t.id} colSpan={2} className="text-center">{t.code}</th>)}</tr>
                  <tr>{paidTypes.map((t) => <><th key={`${t.id}a`} className="faint text-center text-xs">Taken</th><th key={`${t.id}b`} className="faint text-center text-xs">Balance</th></>)}</tr>
                </thead>
                <tbody>
                  {data.employees.map((e) => (
                    <tr key={e.id}>
                      <td><Link href={`/app/employees/${e.id}/leave`} className="font-semibold">{e.name}</Link>{e.empCode && <span className="faint text-xs"> · {e.empCode}</span>}</td>
                      {paidTypes.map((t) => <><td key={`${e.id}${t.id}a`} className="text-center">{data.usage.get(e.id)?.get(t.id) ?? ""}</td><td key={`${e.id}${t.id}b`} className="faint text-center">{t.paid ? (data.balance.get(`${e.id}:${t.id}`) ?? 0) : "-"}</td></>)}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><th>Total taken</th>{paidTypes.map((t) => <><th key={`${t.id}a`} className="text-center">{totals.get(t.id) ?? 0}</th><th key={`${t.id}b`} /></>)}</tr>
                </tfoot>
              </table>
            </div>
          )}
          <p className="faint mt-3 text-xs">Taken is the working days of approved leave inside this month (weekly offs and holidays are not counted; a request that crosses a month is split). Balance is what is left now, not at month end. This is a leave summary, not payroll.</p>
        </Card>
      )}
    </>
  );
}
