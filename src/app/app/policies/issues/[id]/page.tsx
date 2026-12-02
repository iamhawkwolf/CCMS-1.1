import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { ACK_LABEL, REMIND_GAP_DAYS, REMIND_MAX, ackState, ackSummary } from "@/lib/hr/policy";
import { issueRows } from "@/lib/hr/policy-service";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { Badge, Card, Meter, PageHeader, fmtDate } from "@/components/ui";
import { closeIssueAction, remindAction, renewAckAction } from "../../actions";

export const metadata: Metadata = { title: "Acknowledgements" };

const TONE = { ACKNOWLEDGED: "green", OPENED: "blue", SENT: "dim", NOT_SENT: "red" } as const;

export default async function IssuePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const issue = await issueRows(db, ctx, id);
  if (!issue) notFound();
  if (!(await moduleOn(ctx, "policies", issue.clientId))) return <ModuleOff name="Policies and handbook" />;
  const canManage = can(ctx.role, "employees.manage");
  const now = new Date();
  const live = !issue.closedAt && issue.expiresAt.getTime() > now.getTime();
  const s = ackSummary(issue.acks);
  const waiting = issue.acks.filter((a) => !a.acknowledgedAt && a.employee.status !== "EXITED");
  const back = issue.policyVersionId ? "/app/policies" : "/app/policies/handbooks";

  return (
    <>
      <PageHeader eyebrow={`${issue.client.name} · Acknowledgements`} title={issue.title} back={back}>
        <Badge tone={live ? "blue" : "dim"}>{issue.closedAt ? "Closed" : live ? `Links work until ${fmtDate(issue.expiresAt)}` : "Links expired"}</Badge>
      </PageHeader>

      <Card className="mb-5">
        <Meter label={`${s.done} of ${s.total} have acknowledged`} value={s.percent} tone={s.done === s.total ? "green" : "blue"} />
        <p className="faint mt-2 text-xs">Sent {fmtDate(issue.createdAt)}.{issue.note ? ` Note: ${issue.note}` : ""} A reminder goes at most every {REMIND_GAP_DAYS} days, {REMIND_MAX} times.</p>
        {canManage && live && waiting.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <ActionForm action={remindAction.bind(null, issue.id, issue.clientId)} submit={`Remind ${waiting.length} who have not acknowledged`} small className="flex items-center gap-2" />
            <form action={closeIssueAction.bind(null, issue.id, issue.clientId)}><button className="faint text-xs underline" type="submit">Close these links</button></form>
          </div>
        )}
      </Card>

      <Card>
        <table className="table">
          <thead><tr><th>Name</th><th>Role</th><th>Status</th><th>When</th><th>Reminders</th><th /></tr></thead>
          <tbody>
            {issue.acks.map((a) => {
              const st = ackState(a);
              return (
                <tr key={a.id}>
                  <td><Link className="font-semibold" href={`/app/employees/${a.employee.id}`}>{a.employee.name}</Link><div className="faint text-xs">{a.employee.empCode ?? ""}</div></td>
                  <td>{a.employee.designation ?? ""}</td>
                  <td><Badge tone={TONE[st]}>{ACK_LABEL[st]}</Badge>{a.ackName && <div className="faint text-xs">Signed as {a.ackName}</div>}</td>
                  <td>{a.acknowledgedAt ? fmtDate(a.acknowledgedAt) : a.openedAt ? `Opened ${fmtDate(a.openedAt)}` : a.sentAt ? `Sent ${fmtDate(a.sentAt)}` : "-"}</td>
                  <td>{a.remindCount ? `${a.remindCount}${a.lastRemindedAt ? `, last ${fmtDate(a.lastRemindedAt)}` : ""}` : "-"}</td>
                  <td>
                    {canManage && live && !a.acknowledgedAt && a.employee.status !== "EXITED" && (
                      <details><summary className="cursor-pointer text-xs underline">Make a new link</summary>
                        <ActionForm action={renewAckAction.bind(null, a.id, issue.clientId)} submit="Make link" small className="mt-2 grid gap-2">
                          <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="send" /> Also send it now</label>
                        </ActionForm>
                      </details>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </>
  );
}
