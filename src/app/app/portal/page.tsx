import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { APPROVAL_KINDS, STAFF_STATUS_LABEL, approvalHref } from "@/lib/portal/rules";
import { staffApprovals } from "@/lib/portal/service";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { PortalTabs } from "@/components/portal-tabs";
import { Badge, Card, Empty, Field, PageHeader, fmtDate, type Tone } from "@/components/ui";
import { cancelApprovalAction, requestApprovalAction } from "./actions";

export const metadata: Metadata = { title: "Client portal" };

const TONE: Record<string, Tone> = { PENDING: "blue", APPROVED: "green", CHANGES_REQUESTED: "red", CANCELLED: "dim" };

export default async function StaffPortalPage() {
  const ctx = await requireStaff();
  if (!(await isFeatureOn("client_portal", ctx.consultancyId, ctx.plan))) return <ModuleOff name="Client portal" />;
  const [clients, rows, unseen] = await Promise.all([
    db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    staffApprovals(db, ctx),
    db.clientUpload.count({ where: { consultancyId: ctx.consultancyId, seenAt: null, client: clientScope(ctx) } }),
  ]);
  const sentInvoices = await db.invoice.findMany({ where: { consultancyId: ctx.consultancyId, status: { in: ["SENT", "PARTIALLY_PAID"] }, client: clientScope(ctx) }, orderBy: { issueDate: "desc" }, take: 100, select: { id: true, number: true, clientId: true } });
  return (
    <>
      <PageHeader eyebrow="Client portal" title="Client portal: approvals" />
      <PortalTabs active="approvals" unseen={unseen} />
      <div className="grid gap-5 lg:grid-cols-[1fr_1.6fr]">
        <Card className="content-start">
          <h2 className="h-section mb-1">Ask a client to approve something</h2>
          <p className="dim mb-3 text-sm">It appears in their portal and they are emailed. They can approve, or ask for changes with a comment.</p>
          {clients.length === 0 ? <p className="dim text-sm">Add a client first.</p> : (
            <ActionForm action={requestApprovalAction} submit="Send request" resetOnOk>
              <Field label="Client"><select className="input" name="clientId" required>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label="What is it?"><select className="input" name="kind" defaultValue="OTHER">{Object.entries(APPROVAL_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Title" hint="For example: Offer letter for Priya Nair, Senior Accountant"><input className="input" name="title" required maxLength={120} /></Field>
              <Field label="Details (optional)"><textarea className="input" name="details" rows={3} maxLength={1500} /></Field>
              <Field label="About one of their invoices (optional)"><select className="input" name="linked" defaultValue=""><option value="">None</option>{sentInvoices.map((i) => <option key={i.id} value={`INVOICE:${i.id}`}>{i.number}</option>)}</select></Field>
              <Field label="Please reply by (optional)"><input className="input" type="date" name="dueOn" /></Field>
            </ActionForm>
          )}
        </Card>
        <Card className="overflow-x-auto">
          <h2 className="h-section mb-3">Requests</h2>
          {rows.length === 0 ? <Empty title="No requests yet" hint="Ask a client to approve an offer, an attendance sheet or an invoice." /> : (
            <table className="table">
              <thead><tr><th>Request</th><th>Client</th><th>Answer</th><th /></tr></thead>
              <tbody>{rows.map((a) => {
                const href = approvalHref(a.linkedType, a.linkedId);
                return (
                  <tr key={a.id}>
                    <td><span className="font-semibold">{a.title}</span><div className="faint text-xs">{APPROVAL_KINDS[a.kind as keyof typeof APPROVAL_KINDS] ?? a.kind} · asked {fmtDate(a.createdAt)}{a.dueOn ? ` · reply by ${fmtDate(a.dueOn)}` : ""}{href && <> · <Link className="underline" href={href}>open</Link></>}</div></td>
                    <td><Link className="hover:underline" href={`/app/clients/${a.client.id}`}>{a.client.name}</Link></td>
                    <td><Badge tone={TONE[a.status] ?? "dim"}>{STAFF_STATUS_LABEL[a.status as keyof typeof STAFF_STATUS_LABEL] ?? a.status}</Badge>{a.decisionComment && <div className="faint mt-1 text-xs">&ldquo;{a.decisionComment}&rdquo;</div>}{a.decidedAt && <div className="faint text-xs">{fmtDate(a.decidedAt)}</div>}</td>
                    <td>{a.status === "PENDING" && <form action={cancelApprovalAction.bind(null, a.id)}><button className="btn btn-sm" type="submit">Withdraw</button></form>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
