import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { APPROVAL_KINDS, APPROVAL_STATUS_LABEL } from "@/lib/portal/rules";
import { myApprovals, portalFeatures } from "@/lib/portal/service";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, fmtDate, type Tone } from "@/components/ui";
import { daysUntil } from "@/lib/time";
import { decideAction } from "../portal-actions";

export const metadata: Metadata = { title: "Approvals" };

const TONE: Record<string, Tone> = { PENDING: "blue", APPROVED: "green", CHANGES_REQUESTED: "red" };

export default async function PortalApprovals() {
  const ctx = await requireClientUser();
  const f = await portalFeatures(ctx);
  if (!f.approvals) return <Empty title="Not available" hint={`Approvals are not switched on for your account. Please contact ${ctx.consultancyName}.`} />;
  const rows = await myApprovals(db, ctx);
  const open = rows.filter((r) => r.status === "PENDING");
  const done = rows.filter((r) => r.status !== "PENDING");
  return (
    <>
      <PageHeader eyebrow="Approvals" title="Waiting for your answer" back="/portal" />
      {open.length === 0 ? <Empty title="Nothing waiting" hint={`${ctx.consultancyName} will ask here when something needs your approval.`} /> : (
        <div className="grid max-w-3xl gap-4">
          {open.map((a) => (
            <Card key={a.id}>
              <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="h-section">{a.title}</h2><Badge tone="blue">{APPROVAL_KINDS[a.kind as keyof typeof APPROVAL_KINDS] ?? a.kind}</Badge></div>
              {a.details && <p className="mt-2 whitespace-pre-line text-sm">{a.details}</p>}
              <p className="faint mt-1 text-xs">Asked {fmtDate(a.createdAt)}{a.dueOn ? ` · please reply by ${fmtDate(a.dueOn)}` : ""}{a.dueOn && daysUntil(a.dueOn, new Date()) < 0 && <> <Badge tone="red">Overdue</Badge></>}</p>
              <ActionForm action={decideAction.bind(null, a.id)} submit="Send my answer" className="mt-3 grid gap-3">
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2"><input type="radio" name="decision" value="APPROVED" required /> Approve</label>
                  <label className="flex items-center gap-2"><input type="radio" name="decision" value="CHANGES_REQUESTED" required /> Ask for changes</label>
                </div>
                <Field label="Comment" hint="Needed when you ask for changes"><textarea className="input" name="comment" rows={2} maxLength={1000} /></Field>
              </ActionForm>
            </Card>
          ))}
        </div>
      )}
      {done.length > 0 && (
        <Card className="mt-6 max-w-3xl overflow-x-auto">
          <h2 className="h-section mb-3">Answered</h2>
          <table className="table">
            <thead><tr><th>Request</th><th>Your answer</th><th>When</th></tr></thead>
            <tbody>{done.map((a) => <tr key={a.id}><td><span className="font-semibold">{a.title}</span><div className="faint text-xs">{APPROVAL_KINDS[a.kind as keyof typeof APPROVAL_KINDS] ?? a.kind}</div></td><td><Badge tone={TONE[a.status] ?? "dim"}>{APPROVAL_STATUS_LABEL[a.status as keyof typeof APPROVAL_STATUS_LABEL] ?? a.status}</Badge>{a.decisionComment && <div className="faint mt-1 text-xs">&ldquo;{a.decisionComment}&rdquo;</div>}</td><td>{a.decidedAt ? fmtDate(a.decidedAt) : "-"}</td></tr>)}</tbody>
          </table>
        </Card>
      )}
    </>
  );
}
