import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { requisitionClientIds } from "@/lib/services/requisition-admin";
import { MODE_LABEL, STATUS_LABEL, noShowCounts, type Mode } from "@/lib/interview/rules";
import { addDays, istToday } from "@/lib/time";
import { weekStartIST, weekdayShort, dayMonthShort } from "@/lib/dashboard";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Interviews" };

const IST = 330 * 60_000;
const timeOf = (d: Date): string => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const dayKey = (d: Date): string => new Date(d.getTime() + IST).toISOString().slice(0, 10);

// T10.9: the week's interviews across the clients this person works with, plus the ones that need attention.
export default async function InterviewsPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const ctx = await requireStaff();
  const { week } = await searchParams;
  const now = new Date();
  const asked = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? new Date(`${week}T12:00:00+05:30`) : now;
  const start = weekStartIST(Number.isNaN(asked.getTime()) ? now : asked);
  const startInstant = new Date(start.getTime() - IST);
  const end = new Date(startInstant.getTime() + 7 * 86_400_000);
  const ids = await requisitionClientIds(ctx);
  const scope = { profile: { requisition: { clientId: { in: ids }, consultancyId: ctx.consultancyId } } };
  const include = { profile: { select: { name: true, requisition: { select: { id: true, title: true, client: { select: { name: true } } } } } } } as const;

  const [weekRows, attention, recent] = await Promise.all([
    db.interview.findMany({ where: { ...scope, scheduledAt: { gte: startInstant, lt: end } }, orderBy: { scheduledAt: "asc" }, include }),
    db.interview.findMany({ where: { ...scope, OR: [{ status: "AWAITING_SLOT" }, { status: "SCHEDULED", scheduledAt: { lt: now } }] }, orderBy: { createdAt: "asc" }, take: 50, include }),
    db.interview.findMany({ where: { ...scope, scheduledAt: { gte: new Date(now.getTime() - 90 * 86_400_000), lt: now } }, select: { status: true } }),
  ]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const today = dayKey(now);
  const counts = noShowCounts(recent);
  const href = (d: Date) => `/app/interviews?week=${d.toISOString().slice(0, 10)}`;

  return (
    <>
      <PageHeader eyebrow="Interviews" title={`Week of ${dayMonthShort(start)}`}>
        <Link className="btn btn-sm" href={href(addDays(start, -7))}>Earlier</Link>
        <Link className="btn btn-sm" href="/app/interviews">This week</Link>
        <Link className="btn btn-sm" href={href(addDays(start, 7))}>Later</Link>
      </PageHeader>

      <Card className="mb-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {days.map((d) => {
            const key = d.toISOString().slice(0, 10);
            const list = weekRows.filter((r) => dayKey(r.scheduledAt!) === key);
            return (
              <div key={key} className="day" data-today={key === today}>
                <div className="flex items-baseline justify-between"><span className="text-[1.15rem] font-light leading-none">{d.getUTCDate()}</span><span className="faint text-[.7rem]">{key === today ? "Today" : weekdayShort(d)}</span></div>
                {list.map((r) => (
                  <Link key={r.id} href={`/app/requisitions/${r.profile.requisition.id}`} className="task-chip block" title={`${r.profile.name} · ${r.profile.requisition.title} · ${r.profile.requisition.client.name} · ${STATUS_LABEL[r.status]}`} style={r.status === "CANCELLED" ? { textDecoration: "line-through", opacity: 0.6 } : undefined}>
                    {timeOf(r.scheduledAt!)} {r.profile.name}
                  </Link>
                ))}
              </div>
            );
          })}
        </div>
        {weekRows.length === 0 && <p className="faint mt-3 text-sm">No interviews this week.</p>}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="h-section mb-3">Needs attention</h2>
          {attention.length === 0 ? <p className="faint text-sm">Nothing waiting: every offered time has been booked and every held interview has its outcome.</p> : (
            <ul className="grid gap-2">
              {attention.map((r) => (
                <li key={r.id}>
                  <Link href={`/app/requisitions/${r.profile.requisition.id}`} className="glass-flat flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span><span className="font-medium">{r.profile.name}</span> <span className="faint">· {r.profile.requisition.title} · round {r.round}{r.mode ? ` · ${MODE_LABEL[r.mode as Mode]}` : ""}</span></span>
                    <Badge tone={r.status === "AWAITING_SLOT" ? "blue" : "red"}>{r.status === "AWAITING_SLOT" ? "Waiting for the candidate to pick" : "Held: record the outcome"}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="h-section mb-3">Last 90 days</h2>
          {recent.length === 0 ? <Empty title="No interviews yet" hint="Schedule one from a candidate on a requisition." /> : (
            <dl className="grid gap-2 text-sm">
              <div className="flex justify-between"><dt className="faint">Held</dt><dd>{counts.held}</dd></div>
              <div className="flex justify-between"><dt className="faint">Candidate did not come</dt><dd>{counts.candidate}</dd></div>
              <div className="flex justify-between"><dt className="faint">Panel did not come</dt><dd>{counts.panel}</dd></div>
            </dl>
          )}
        </Card>
      </div>
    </>
  );
}
