import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { formatRupees } from "@/lib/billing/gst";
import { isoDate } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";
import { DEFAULT_SAC, FEE_LABEL, FEE_MODELS, FEE_RATE_LABEL, monthLabel, periodOf, planDue, type PlanLike } from "@/lib/invoicing/rules";
import { ActionForm } from "@/components/action-form";
import { InvoicesTabs } from "@/components/invoices-tabs";
import { Badge, Card, Empty, ErrorLine, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { deletePlanAction, generateNowAction, savePlanAction } from "../billing-actions";

export const metadata: Metadata = { title: "Fee plans" };

type Plan = { feeModel: (typeof FEE_MODELS)[number]; description: string; ratePaise: number; sac: string; dueDays: number; dayOfMonth: number; autoDraft: boolean; startsOn: Date; endsOn: Date | null; active: boolean; headcount: number | null };

function PlanFields({ p }: { p?: Plan }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="How this client is billed"><select className="input" name="feeModel" defaultValue={p?.feeModel ?? "RETAINER"}>{FEE_MODELS.map((m) => <option key={m} value={m}>{FEE_LABEL[m]}</option>)}</select></Field>
      <Field label="Rate (₹, before GST)" hint={Object.values(FEE_RATE_LABEL).join(" · ")}><input className="input" name="rate" inputMode="decimal" required defaultValue={p ? String(p.ratePaise / 100) : ""} /></Field>
      <div className="sm:col-span-2"><Field label="Invoice line says" hint="For example: HR retainer. The month is added for you."><input className="input" name="description" required maxLength={200} defaultValue={p?.description ?? ""} /></Field></div>
      <Field label="SAC code"><input className="input" name="sac" inputMode="numeric" defaultValue={p?.sac ?? DEFAULT_SAC} /></Field>
      <Field label="Payment due in (days)"><input className="input" name="dueDays" inputMode="numeric" defaultValue={String(p?.dueDays ?? 15)} /></Field>
      <Field label="Draft on this day of the month" hint="The 31st means the last day"><input className="input" name="dayOfMonth" inputMode="numeric" defaultValue={String(p?.dayOfMonth ?? 1)} /></Field>
      <Field label="Per head: head count" hint="Blank counts the staff recorded for the client"><input className="input" name="headcount" inputMode="numeric" defaultValue={p?.headcount ? String(p.headcount) : ""} /></Field>
      <Field label="Starts on"><input className="input" type="date" name="startsOn" required defaultValue={p ? isoDate(p.startsOn) : isoDate(istToday(new Date()))} /></Field>
      <Field label="Ends on (optional)"><input className="input" type="date" name="endsOn" defaultValue={p?.endsOn ? isoDate(p.endsOn) : ""} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="autoDraft" defaultChecked={p?.autoDraft ?? true} /> Draft the invoice automatically</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={p?.active ?? true} /> Plan is active</label>
    </div>
  );
}

export default async function PlansPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireStaff();
  const { error } = await searchParams;
  const admin = ctx.role === "ADMIN";
  const now = new Date();
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, feePlan: true } });

  return (
    <>
      <PageHeader eyebrow="Billing" title="Fee plans" />
      <InvoicesTabs active="plans" />
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="mb-5 max-w-3xl">
        <Notice>
          Set what each client pays and the invoice is drafted for you on the chosen day each month: a retainer is one line, per head is the head count times the rate, and hourly bills the tracked time that has not been invoiced yet (see Time). A fixed fee is drafted when you press the button. Drafts wait for you to check and send them.
          {!admin ? " Only an admin can change the fees." : ""}
        </Notice>
      </div>
      {clients.length === 0 ? <Empty title="No clients yet" hint="Add a client first." /> : (
        <div className="grid max-w-4xl gap-4">
          {clients.map((c) => {
            const p = c.feePlan;
            const due = p ? planDue(p as unknown as PlanLike, now) : null;
            return (
              <Card key={c.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="h-section"><Link className="hover:underline" href={`/app/clients/${c.id}`}>{c.name}</Link></h2>
                  {p ? <div className="flex flex-wrap items-center gap-2"><Badge tone={p.active ? "green" : "dim"}>{p.active ? FEE_LABEL[p.feeModel] : "Paused"}</Badge>{p.autoDraft && p.feeModel !== "FIXED" && p.active && <Badge tone="blue">{due ? "Drafting is due" : `Next: day ${p.dayOfMonth}`}</Badge>}</div> : <Badge tone="dim">No plan</Badge>}
                </div>
                {p && (
                  <p className="dim mt-2 text-sm">
                    {p.description}: <strong>{formatRupees(p.ratePaise)}</strong> {p.feeModel === "HOURLY" ? "an hour" : p.feeModel === "PER_HEAD" ? "per head a month" : p.feeModel === "RETAINER" ? "a month" : "in all"}, plus GST · due {p.dueDays} days after issue · from {fmtDate(p.startsOn)}{p.endsOn ? ` to ${fmtDate(p.endsOn)}` : ""}
                    {p.lastPeriod ? ` · last drafted for ${monthLabel(p.lastPeriod)}` : ""}
                  </p>
                )}
                {admin && (
                  <div className="mt-3 flex flex-wrap items-start gap-3">
                    <details className="min-w-0 flex-1">
                      <summary className="cursor-pointer text-sm">{p ? "Change the plan" : "Set up a plan"}</summary>
                      <div className="mt-3"><ActionForm action={savePlanAction.bind(null, c.id)} submit="Save plan"><PlanFields p={p ?? undefined} /></ActionForm></div>
                    </details>
                    {p && <form action={generateNowAction.bind(null, c.id)}><button className="btn btn-sm" type="submit">Draft {monthLabel(periodOf(now))} now</button></form>}
                    {p && <form action={deletePlanAction.bind(null, c.id)}><button className="btn btn-sm btn-danger" type="submit">Remove plan</button></form>}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
