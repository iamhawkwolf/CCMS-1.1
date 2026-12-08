import Link from "next/link";
import { db } from "@/lib/db";
import type { Ctx } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { upcomingHrDates } from "@/lib/hr/dates";
import { waitingAcks } from "@/lib/hr/policy-service";
import { employeeScope, headcountByClient } from "@/lib/hr/service";
import { istToday } from "@/lib/time";
import { staffDocWhere } from "@/lib/vault/service";
import { Badge, Card, fmtDate } from "@/components/ui";

const KIND = { birthday: "Birthday", anniversary: "Anniversary", probation: "Probation ends" } as const;

/** The dashboard's "People" card: headcount per client and the next two weeks of birthdays, anniversaries and probation ends. */
export async function HrSummary({ ctx }: { ctx: Ctx }) {
  if (!(await moduleOn(ctx, "staff_profiles"))) return null;
  const today = istToday(new Date());
  const [headcount, people, clients] = await Promise.all([
    headcountByClient(db, ctx),
    db.employee.findMany({ where: { ...employeeScope(ctx), status: { not: "EXITED" } }, select: { id: true, name: true, status: true, dateOfBirth: true, joinedOn: true, probationEndsOn: true, clientId: true } }),
    db.client.findMany({ where: { id: { in: [...new Set((await db.employee.findMany({ where: employeeScope(ctx), select: { clientId: true }, distinct: ["clientId"] })).map((x) => x.clientId))] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  if (people.length === 0 && !can(ctx.role, "employees.manage")) return null;
  const events = upcomingHrDates(people, today, 14).slice(0, 8);
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const total = [...headcount.values()].reduce((n, h) => n + h.total, 0);
  const vaultOn = await moduleOn(ctx, "document_vault");
  const onboardingOn = await moduleOn(ctx, "onboarding");
  const starting = onboardingOn ? await db.employee.count({ where: { ...employeeScope(ctx), onboarding: { is: { completedAt: null } }, joinedOn: { gte: today, lte: new Date(today.getTime() + 7 * 86_400_000) } } }) : 0;
  const leaveOn = await moduleOn(ctx, "leave");
  const leaveWaiting = leaveOn ? await db.leaveRequest.count({ where: { status: "PENDING", employee: employeeScope(ctx) } }) : 0;
  const exitOn = await moduleOn(ctx, "exit");
  const leavingSoon = exitOn ? await db.exitCase.count({ where: { state: "OPEN", lastWorkingOn: { lte: new Date(today.getTime() + 14 * 86_400_000) }, employee: employeeScope(ctx) } }) : 0;
  const policiesOn = await moduleOn(ctx, "policies");
  const ackWaiting = policiesOn ? await waitingAcks(db, ctx, new Date()) : 0;
  const awaiting = onboardingOn ? await db.docRequest.count({ where: { consultancyId: ctx.consultancyId, employee: employeeScope(ctx), completedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } }) : 0;
  const expiring = vaultOn ? await db.vaultDoc.count({ where: staffDocWhere(ctx, { deletedAt: null, expiresOn: { not: null, lte: new Date(today.getTime() + 30 * 86_400_000) } }) }) : 0;

  return (
    <Card className="mb-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="h-section">People</h2>
        <div className="flex flex-wrap items-center gap-2">{starting > 0 && <Link href="/app/onboarding"><Badge tone="blue">{starting} joining this week</Badge></Link>}{awaiting > 0 && <Link href="/app/onboarding"><Badge tone="dim">{awaiting} waiting on documents</Badge></Link>}{ackWaiting > 0 && <Link href="/app/policies"><Badge tone="dim">{ackWaiting} acknowledgement{ackWaiting === 1 ? "" : "s"} waiting</Badge></Link>}{leavingSoon > 0 && <Link href="/app/exits"><Badge tone="dim">{leavingSoon} leaving within 2 weeks</Badge></Link>}{leaveWaiting > 0 && <Link href="/app/leave"><Badge tone="blue">{leaveWaiting} leave request{leaveWaiting === 1 ? "" : "s"} waiting</Badge></Link>}{expiring > 0 && <Link href="/app/vault?expiring=1"><Badge tone="red">{expiring} document{expiring === 1 ? "" : "s"} expiring or expired</Badge></Link>}<Link href="/app/employees" className="btn btn-sm">All employees</Link></div>
      </div>
      {people.length === 0 ? (
        <p className="dim text-sm">No employees yet. <Link href="/app/employees/new" className="underline">Add one</Link> or <Link href="/app/employees/import" className="underline">import a file</Link>.</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <div className="num text-3xl leading-none">{total}</div>
            <div className="dim mb-3 text-sm">people across {clients.length} client{clients.length === 1 ? "" : "s"}</div>
            <ul className="grid gap-1.5 text-sm">
              {clients.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3">
                  <Link href={`/app/employees?client=${c.id}`} className="truncate">{c.name}</Link>
                  <span className="flex shrink-0 items-center gap-1.5">{headcount.get(c.id)?.onboarding ? <Badge tone="blue">{headcount.get(c.id)!.onboarding} onboarding</Badge> : null}<span className="num">{headcount.get(c.id)?.total ?? 0}</span></span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="dim mb-2 text-sm">Next 14 days</div>
            {events.length === 0 ? <p className="faint text-sm">No birthdays, anniversaries or probation ends.</p> : (
              <ul className="grid gap-1.5 text-sm">
                {events.map((e) => (
                  <li key={`${e.kind}${e.employeeId}`} className="flex items-center justify-between gap-3">
                    <Link href={`/app/employees/${e.employeeId}`} className="truncate">{nameOf.get(e.employeeId)}</Link>
                    <span className="faint shrink-0 text-xs">{KIND[e.kind]}{e.years ? ` (${e.years}y)` : ""} · {e.inDays === 0 ? "today" : fmtDate(e.on)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
