import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";
import { STATUS_LABEL } from "@/lib/requisition/rules";
import { daysUntil } from "@/lib/time";
import { PortalOverview } from "@/components/portal-overview";
import { ActionForm } from "@/components/action-form";
import { raiseRequisition } from "./actions";

export const metadata: Metadata = { title: "Your hiring" };

export default async function PortalHome({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireClientUser();
  const { error } = await searchParams;
  const [portalOn, reqOn] = await Promise.all([isFeatureOn("client_portal", ctx.consultancyId, ctx.plan, ctx.clientId), isFeatureOn("requisition_tracker", ctx.consultancyId, ctx.plan, ctx.clientId)]);
  if (!portalOn) return <Empty title="Portal unavailable" hint={`Your portal is not switched on. Please contact ${ctx.consultancyName}.`} />;
  if (!reqOn) return <><PortalOverview ctx={ctx} /><Empty title="Nothing here yet" hint={`Hiring tracking is not enabled for your account. Please contact ${ctx.consultancyName}.`} /></>;

  const reqs = await db.requisition.findMany({ where: { clientId: ctx.clientId, consultancyId: ctx.consultancyId }, orderBy: { createdAt: "desc" }, include: { profiles: { select: { stage: true } } } });

  return (
    <>
      <PortalOverview ctx={ctx} />
      <PageHeader eyebrow="Your hiring" title="Open roles and candidates" />
      {error && <p role="alert" className="badge b-red mb-4" style={{ textTransform: "none" }}>{error}</p>}
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="grid content-start gap-3">
          {reqs.length === 0 ? <Empty title="No requisitions yet" hint="Raise your first requirement on the right." /> : reqs.map((r) => {
            const waiting = r.profiles.filter((p) => p.stage === "SUBMITTED").length;
            return (
              <Link key={r.id} href={`/portal/requisitions/${r.id}`}>
                <Card hover className="flex flex-wrap items-center justify-between gap-3">
                  <div><div className="h-section">{r.title}</div><div className="faint text-xs">{r.openings} opening{r.openings > 1 ? "s" : ""}{r.deadline ? ` · by ${fmtDate(r.deadline)}` : ""}</div></div>
                  <div className="flex gap-2">{r.status === "OPEN" && r.deadline && daysUntil(r.deadline, new Date()) < 0 && <Badge tone="red">Overdue by {-daysUntil(r.deadline, new Date())} days</Badge>}{r.status !== "OPEN" && <Badge tone="dim">{STATUS_LABEL[r.status]}</Badge>}{waiting > 0 && <Badge tone="blue">{waiting} to review</Badge>}<Badge tone="blue">{r.profiles.length} profiles</Badge></div>
                </Card>
              </Link>
            );
          })}
        </div>
        <Card className="content-start">
          <h2 className="h-section mb-3">Raise a requisition</h2>
          <p className="dim mb-3 text-sm">Only the role and openings are required. The more you tell us, the better the candidates.</p>
          <ActionForm action={raiseRequisition} submit={`Send to ${ctx.consultancyName}`} resetOnOk>
            <Field label="Role"><input className="input" name="title" required maxLength={120} placeholder="Senior Accountant" /></Field>
            <Field label="Department"><input className="input" name="department" placeholder="Finance" maxLength={80} /></Field>
            <Field label="Openings"><input className="input" name="openings" type="number" min={1} max={500} defaultValue={1} required /></Field>
            <Field label="Priority"><select className="input" name="priority" defaultValue="NORMAL"><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select></Field>
            <Field label="Location"><input className="input" name="location" maxLength={120} placeholder="Bengaluru, hybrid" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Experience from (years)"><input className="input" name="experienceMin" type="number" min={0} max={60} /></Field>
              <Field label="to (years)"><input className="input" name="experienceMax" type="number" min={0} max={60} /></Field>
              <Field label="Budget from (₹ a year)"><input className="input" name="budgetMin" type="number" min={0} /></Field>
              <Field label="to (₹ a year)"><input className="input" name="budgetMax" type="number" min={0} /></Field>
            </div>
            <Field label="Key skills" hint="Separate with commas."><input className="input" name="skills" placeholder="Tally, GST filing, TDS" /></Field>
            <Field label="Needed by"><input className="input" name="deadline" type="date" min={new Date().toISOString().slice(0, 10)} /></Field>
            <Field label="Job description or notes"><textarea className="input" name="notes" rows={3} maxLength={2000} placeholder="Paste the job description, or anything we should know." /></Field>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
