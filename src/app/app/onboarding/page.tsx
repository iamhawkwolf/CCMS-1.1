import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { checklistProgress, startsThisWeek } from "@/lib/hr/onboarding";
import { joinedCandidates } from "@/lib/hr/onboarding-service";
import { employeeScope } from "@/lib/hr/service";
import { istToday } from "@/lib/time";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { Badge, ButtonLink, Card, Empty, Meter, PageHeader, fmtDate } from "@/components/ui";
import { startFromJoinedAction, startOnboardingAction } from "./actions";

export const metadata: Metadata = { title: "Onboarding" };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "onboarding"))) return <ModuleOff name="Onboarding" />;
  const sp = await searchParams;
  const canManage = can(ctx.role, "employees.manage");
  const today = istToday(new Date());
  const [joined, people] = await Promise.all([
    joinedCandidates(db, ctx),
    db.employee.findMany({
      where: { ...employeeScope(ctx), OR: [{ status: "ONBOARDING" }, { onboarding: { is: { completedAt: null } } }] },
      orderBy: [{ joinedOn: "asc" }, { name: "asc" }],
      take: 200,
      select: { id: true, name: true, designation: true, joinedOn: true, client: { select: { name: true } }, onboarding: { select: { id: true, welcomeSentAt: true } }, checklist: { where: { scope: "ONBOARDING" }, select: { doneAt: true, dueOn: true } }, docRequests: { orderBy: { createdAt: "desc" }, take: 1, select: { completedAt: true, revokedAt: true, expiresAt: true } }, bgvChecks: { select: { status: true } } },
    }),
  ]);

  return (
    <>
      <PageHeader eyebrow="People" title="Onboarding">
        <ButtonLink href="/app/onboarding/checklist">Checklists by client</ButtonLink>
      </PageHeader>
      <PeopleTabs ctx={ctx} active="onboarding" />
      {sp.error && <p role="alert" className="badge b-red mb-4" style={{ textTransform: "none" }}>{sp.error}</p>}

      <Card className="mb-5">
        <h2 className="h-section mb-1">Joined, not yet onboarded</h2>
        <p className="dim mb-3 text-sm">Candidates your client marked as joined. Starting onboarding makes their staff record from the candidate details and sets up the joining checklist.</p>
        {joined.length === 0 ? <p className="faint text-sm">No one is waiting. When a client marks a candidate as joined, they appear here.</p> : (
          <table className="table">
            <thead><tr><th>Name</th><th>Role</th><th>Client</th><th>Joined</th><th /></tr></thead>
            <tbody>
              {joined.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.name}</td><td>{p.requisition.title}</td><td>{p.requisition.client.name}</td><td>{fmtDate(p.stageChangedAt)}</td>
                  <td className="text-right">{canManage && <form action={startFromJoinedAction.bind(null, p.id)}><button className="btn btn-sm btn-primary" type="submit">Start onboarding</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card>
        <h2 className="h-section mb-3">In onboarding</h2>
        {people.length === 0 ? <Empty title="No one is being onboarded" hint="Start onboarding from the list above, or open an employee and set their status to Onboarding." /> : (
          <table className="table">
            <thead><tr><th>Name</th><th>Client</th><th>Joining</th><th>Checklist</th><th>Documents</th><th>Background check</th><th /></tr></thead>
            <tbody>
              {people.map((p) => {
                const pr = checklistProgress(p.checklist, today);
                const req = p.docRequests[0];
                const docs = !req ? "Not asked" : req.completedAt ? "Received" : req.revokedAt ? "Withdrawn" : req.expiresAt < new Date() ? "Link expired" : "Waiting";
                const bgv = p.bgvChecks.length === 0 ? "-" : p.bgvChecks.some((b) => b.status === "DISCREPANCY") ? "Discrepancy" : p.bgvChecks.every((b) => b.status === "CLEAR") ? "Clear" : "Open";
                return (
                  <tr key={p.id}>
                    <td><Link href={`/app/employees/${p.id}/onboarding`} className="font-semibold">{p.name}</Link><div className="faint text-xs">{p.designation ?? ""}</div></td>
                    <td>{p.client.name}</td>
                    <td>{fmtDate(p.joinedOn)}{startsThisWeek(p.joinedOn, today) && <> <Badge tone="blue">this week</Badge></>}</td>
                    <td style={{ minWidth: "9rem" }}>{p.onboarding ? <><Meter label={`${pr.done} of ${pr.total}`} value={pr.percent} tone={pr.overdue ? "red" : "blue"} />{pr.overdue > 0 && <Badge tone="red">{pr.overdue} overdue</Badge>}</> : <span className="faint">Not started</span>}</td>
                    <td><Badge tone={docs === "Received" ? "green" : docs === "Waiting" ? "blue" : "dim"}>{docs}</Badge></td>
                    <td><Badge tone={bgv === "Clear" ? "green" : bgv === "Discrepancy" ? "red" : bgv === "Open" ? "blue" : "dim"}>{bgv}</Badge></td>
                    <td className="text-right">{!p.onboarding && canManage ? <form action={startOnboardingAction.bind(null, p.id)}><button className="btn btn-sm" type="submit">Start checklist</button></form> : <Link className="btn btn-sm" href={`/app/employees/${p.id}/onboarding`}>Open</Link>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
