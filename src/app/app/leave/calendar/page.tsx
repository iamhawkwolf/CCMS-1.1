import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { moduleOn } from "@/lib/hr/gate";
import { addDaysUtc, isoDate, utcDate } from "@/lib/hr/dates";
import { WEEKDAY, monthKey, parseMonth } from "@/lib/hr/leave";
import { calendarData } from "@/lib/hr/leave-service";
import { istToday } from "@/lib/time";
import { LeaveTabs } from "@/components/leave-tabs";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { Card, Empty, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Team leave calendar" };

const monthLabel = (d: Date): string => d.toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function LeaveCalendar({ searchParams }: { searchParams: Promise<{ client?: string; month?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "leave"))) return <ModuleOff name="Leave and holidays" />;
  const sp = await searchParams;
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const chosen = clients.find((c) => c.id === sp.client) ?? clients[0];
  const today = istToday(new Date());
  const month = parseMonth(sp.month) ?? utcDate(today.getUTCFullYear(), today.getUTCMonth() + 1, 1);
  const data = chosen ? await calendarData(db, ctx, chosen.id, month) : null;
  const prev = monthKey(utcDate(month.getUTCFullYear(), month.getUTCMonth(), 1)), next = monthKey(utcDate(month.getUTCFullYear(), month.getUTCMonth() + 2, 1));
  const q = (m: string) => `/app/leave/calendar?client=${chosen?.id ?? ""}&month=${m}`;

  const cells: Array<Date | null> = [];
  if (data) {
    for (let i = 0; i < month.getUTCDay(); i++) cells.push(null);
    for (let d = new Date(month); d.getTime() <= data.end.getTime(); d = addDaysUtc(d, 1)) cells.push(d);
  }

  return (
    <>
      <PageHeader eyebrow="People" title="Team leave calendar" />
      <PeopleTabs ctx={ctx} active="leave" />
      <LeaveTabs active="calendar" client={chosen?.id} />
      {!chosen || !data ? <Empty title="No clients yet" hint="Add a client first." /> : (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <form className="flex items-center gap-2" action="/app/leave/calendar">
              <select className="input" style={{ maxWidth: "16rem" }} name="client" defaultValue={chosen.id} aria-label="Client">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <input type="hidden" name="month" value={monthKey(month)} />
              <button className="btn btn-sm" type="submit">Show</button>
            </form>
            <div className="flex items-center gap-2"><Link className="btn btn-sm" href={q(prev)}>Earlier</Link><strong>{monthLabel(month)}</strong><Link className="btn btn-sm" href={q(next)}>Later</Link></div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs">{WEEKDAY.map((w) => <div key={w} className="faint pb-1">{w.slice(0, 3)}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((d, i) => {
              if (!d) return <div key={`b${i}`} />;
              const key = isoDate(d);
              const hol = data.holidays.find((h) => isoDate(h.date) === key);
              const off = data.cfg.weekOffs.includes(d.getUTCDay());
              const away = data.requests.filter((r) => r.fromDate.getTime() <= d.getTime() && r.toDate.getTime() >= d.getTime());
              return (
                <div key={key} className={`glass-flat min-h-20 p-1.5 text-xs ${off || hol ? "opacity-70" : ""}`} style={isoDate(today) === key ? { outline: "2px solid var(--blue)" } : undefined}>
                  <div className="faint">{d.getUTCDate()}</div>
                  {hol && <div className="font-semibold">{hol.name}</div>}
                  {off && !hol && <div className="faint">Off</div>}
                  {!off && !hol && away.map((r) => <div key={r.id} className="truncate" title={`${r.employee.name}: ${r.leaveType.code}${r.status === "PENDING" ? " (waiting)" : ""}`}>{r.employee.name.split(/\s+/)[0]} <span className="faint">{r.leaveType.code}{r.half ? "½" : ""}{r.status === "PENDING" ? "?" : ""}</span></div>)}
                </div>
              );
            })}
          </div>
          <p className="faint mt-3 text-xs">Names are the people on leave that day. A question mark means the request is still waiting for a decision. Weekly offs ({data.cfg.weekOffs.map((n) => WEEKDAY[n]).join(", ")}) and holidays are greyed.</p>
        </Card>
      )}
    </>
  );
}
