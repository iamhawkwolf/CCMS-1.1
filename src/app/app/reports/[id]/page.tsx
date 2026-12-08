import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { isFeatureOn } from "@/lib/features/server";
import { MAX_NOTE, monthLabel, readData } from "@/lib/reports/rules";
import { findReport } from "@/lib/reports/service";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { ReportBody } from "@/components/report-body";
import { Badge, Card, Field, PageHeader, fmtDate } from "@/components/ui";
import { noteAction, refreshAction, sendAction } from "../actions";

export const metadata: Metadata = { title: "Monthly report" };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!(await isFeatureOn("analytics", ctx.consultancyId, ctx.plan))) return <ModuleOff name="Reports and analytics" />;
  const { id } = await params;
  const r = await findReport(db, ctx, id);
  if (!r) notFound();
  const admin = can(ctx.role, "reports.manage");
  const sent = r.status === "SENT";
  const plan = await db.reportPlan.findUnique({ where: { clientId: r.clientId } });
  const to = sent ? (r.sentTo as { emails?: string[]; whatsapp?: string[] } | null) : plan;
  const emails = to?.emails ?? [], phones = to?.whatsapp ?? [];

  return (
    <>
      <PageHeader eyebrow={r.client.name} title={`${monthLabel(r.period)} report`} back="/app/reports">
        <a className="btn btn-sm" href={`/api/reports/${r.id}/pdf`} target="_blank" rel="noreferrer">Open the PDF</a>
        <Badge tone={sent ? "green" : "dim"}>{sent ? `sent ${fmtDate(r.sentAt!)}` : "draft"}</Badge>
      </PageHeader>
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <Card><ReportBody data={readData(r.data, r.period, r.client.name)} note={r.summaryNote} /></Card>
        <div className="grid content-start gap-4">
          {admin && !sent && (
            <Card>
              <h2 className="h-section mb-2">Summary note</h2>
              <p className="dim mb-2 text-xs">Printed at the top of the report, above the numbers. Optional.</p>
              <ActionForm action={noteAction.bind(null, r.id)} submit="Save note">
                <Field label="Note for the client"><textarea className="input" name="note" rows={6} maxLength={MAX_NOTE} defaultValue={r.summaryNote ?? ""} /></Field>
              </ActionForm>
              <form action={refreshAction.bind(null, r.clientId, r.period)} className="mt-3"><button className="btn btn-sm" type="submit">Refresh the numbers</button></form>
            </Card>
          )}
          <Card>
            <h2 className="h-section mb-2">{sent ? "Sent to" : "Will be sent to"}</h2>
            {emails.length + phones.length === 0 ? <p className="dim text-sm">No email or WhatsApp recipients. The report is kept in the client&apos;s portal only. <Link className="underline" href="/app/reports">Add recipients</Link></p> : (
              <ul className="grid gap-1 text-sm">{emails.map((e) => <li key={e}>{e}</li>)}{phones.map((p) => <li key={p}>WhatsApp {p}</li>)}</ul>
            )}
            <p className="faint mt-2 text-xs">Also saved in the client&apos;s portal under Reports, as the same file.</p>
            {admin && !sent && (
              <div className="mt-3">
                <ActionForm action={sendAction.bind(null, r.id)} submit="Send now"><span className="faint text-xs">The numbers are refreshed at the moment of sending. After this the report cannot be changed.</span></ActionForm>
              </div>
            )}
            {sent && <p className="mt-3 text-sm"><a className="underline" href={`/r/${r.shareToken}`} target="_blank" rel="noreferrer">The client&apos;s link</a></p>}
          </Card>
        </div>
      </div>
    </>
  );
}
