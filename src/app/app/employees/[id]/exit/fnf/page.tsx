import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { isFeatureOn } from "@/lib/features/server";
import { moduleOn } from "@/lib/hr/gate";
import { currentExit, fnfDefaults } from "@/lib/hr/exit-service";
import { LABEL, computeFnf, inr, readInputs, type FnfInputs } from "@/lib/hr/fnf";
import { employeeFor } from "@/lib/hr/service";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { Badge, Card, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { approveFnfAction, reopenFnfAction, saveFnfAction } from "../../../../exits/actions";

export const metadata: Metadata = { title: "Full and final" };

const MONEY = ["bonus", "otherEarnings", "reimbursements", "advanceRecovery", "assetRecovery", "otherDeductions", "tds"] as const;

export default async function FnfPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const e = await employeeFor(db, ctx, id);
  if (!e) notFound();
  if (!(await moduleOn(ctx, "exit", e.clientId))) return <ModuleOff name="Exit and full and final" />;
  const c = await currentExit(db, ctx, id);
  if (!c) notFound();
  const canManage = can(ctx.role, "employees.manage") && c.state !== "WITHDRAWN";
  const leaveOn = await isFeatureOn("leave", ctx.consultancyId, ctx.plan, e.clientId);
  const saved = readInputs(c.fnf?.inputs);
  const inputs: FnfInputs = saved ?? (await fnfDefaults(db, ctx, c, leaveOn));
  const result = computeFnf(inputs);
  const approved = c.fnf?.status === "APPROVED";
  const locked = approved || !canManage || c.state === "COMPLETED";
  const n = (k: keyof FnfInputs) => String(inputs[k] ?? "");

  return (
    <>
      <PageHeader eyebrow={`${e.client.name} · Full and final`} title={e.name} back={`/app/employees/${id}/exit`}>
        <Badge tone={approved ? "green" : c.fnf ? "blue" : "dim"}>{approved ? "Approved" : c.fnf ? "Draft" : "Not saved yet"}</Badge>
      </PageHeader>

      <Notice>This is a worksheet to help you work out the settlement, not a final figure. The rules differ between companies and change with the law: check each line against the company's policy, appointment letter and the client's payroll before you approve it. Tax is entered, not calculated.</Notice>

      <div className="mt-5 grid gap-5 xl:grid-cols-[3fr_2fr]">
        <Card>
          <h2 className="h-section mb-3">Inputs</h2>
          <ActionForm action={saveFnfAction.bind(null, c.id, id)} submit={c.fnf ? "Save and recalculate" : "Save the worksheet"} className="grid gap-4">
            <fieldset disabled={locked} className="grid gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={LABEL.monthlyGross} hint="From the client's payroll"><input className="input" name="monthlyGross" inputMode="numeric" defaultValue={n("monthlyGross")} /></Field>
                <Field label={`${LABEL.monthlyBasic} (with dearness allowance)`}><input className="input" name="monthlyBasic" inputMode="numeric" defaultValue={n("monthlyBasic")} /></Field>
                <Field label="A day's pay is the month divided by"><select className="input" name="monthDays" defaultValue={n("monthDays")}><option>26</option><option>30</option><option>31</option></select></Field>
                <Field label="A day's basic is the month divided by" hint="26 is the usual reading for gratuity"><select className="input" name="encashBasisDays" defaultValue={n("encashBasisDays")}><option>26</option><option>30</option></select></Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={LABEL.unpaidSalaryDays} hint="Days worked in the last month and not yet paid"><input className="input" name="unpaidSalaryDays" inputMode="decimal" defaultValue={n("unpaidSalaryDays")} /></Field>
                <Field label={LABEL.encashDays} hint={leaveOn ? "Starts from the earned leave balance" : "Leave is switched off, so type it"}><input className="input" name="encashDays" inputMode="decimal" defaultValue={n("encashDays")} /></Field>
                <Field label={LABEL.noticeRequiredDays}><input className="input" name="noticeRequiredDays" inputMode="numeric" defaultValue={n("noticeRequiredDays")} /></Field>
                <Field label={LABEL.noticeServedDays}><input className="input" name="noticeServedDays" inputMode="numeric" defaultValue={n("noticeServedDays")} /></Field>
                <Field label={LABEL.noticeWaivedDays} hint="Days the company let the person off"><input className="input" name="noticeWaivedDays" inputMode="decimal" defaultValue={n("noticeWaivedDays")} /></Field>
                <Field label={LABEL.noticePayInLieuDays} hint="For a termination without notice"><input className="input" name="noticePayInLieuDays" inputMode="decimal" defaultValue={n("noticePayInLieuDays")} /></Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {MONEY.map((k) => <Field key={k} label={LABEL[k]}><input className="input" name={k} inputMode="numeric" defaultValue={n(k)} /></Field>)}
              </div>
              <div className="grid gap-1 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" name="gratuityApplies" defaultChecked={inputs.gratuityApplies} /> The Payment of Gratuity Act covers this workplace</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="deathOrDisability" defaultChecked={inputs.deathOrDisability} /> The exit is due to death or disablement</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="count240" defaultChecked={inputs.count240} /> Count 4 years and 240 days as five years (for some establishments)</label>
              </div>
              <Field label="Note for the file"><input className="input" name="note" maxLength={400} defaultValue={c.fnf?.note ?? ""} /></Field>
            </fieldset>
          </ActionForm>
        </Card>

        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Worked out</h2>
            {!c.fnf && <p className="faint mb-2 text-xs">Figures below use the starting inputs. Save to keep them.</p>}
            <table className="table">
              <thead><tr><th>Item</th><th className="text-right">Amount</th></tr></thead>
              <tbody>
                {result.lines.map((l) => (
                  <tr key={l.key}>
                    <td><div>{l.kind === "DEDUCTION" ? "Less: " : ""}{l.label}</div><div className="faint text-xs">{l.how}</div></td>
                    <td className="text-right">{l.kind === "DEDUCTION" ? "−" : ""}{inr(l.amount)}</td>
                  </tr>
                ))}
                <tr><td className="font-semibold">Earnings</td><td className="text-right">{inr(result.earnings)}</td></tr>
                <tr><td className="font-semibold">Deductions</td><td className="text-right">−{inr(result.deductions)}</td></tr>
                <tr><td className="font-semibold">{result.net < 0 ? "The person owes" : "Net to the employee"}</td><td className="text-right font-semibold">{result.net < 0 ? "−" : ""}{inr(result.net)}</td></tr>
              </tbody>
            </table>
            {c.fnf && <p className="faint mt-2 text-xs">Last saved {fmtDate(c.fnf.updatedAt)}.</p>}
          </Card>

          {canManage && c.fnf && (
            <Card>
              <h2 className="h-section mb-1">{approved ? "Approved" : "Approve"}</h2>
              <p className="dim mb-3 text-sm">{approved ? `Approved on ${fmtDate(c.fnf.approvedAt)}. Reopen it to change a figure.` : "Approving fixes these figures so the exit can be completed. You can reopen it later if something changes."}</p>
              {approved
                ? c.state !== "COMPLETED" && <form action={reopenFnfAction.bind(null, c.id, id)}><button className="btn btn-sm" type="submit">Reopen the worksheet</button></form>
                : <form action={approveFnfAction.bind(null, c.id, id)}><button className="btn btn-sm btn-primary" type="submit">Approve this worksheet</button></form>}
            </Card>
          )}
          <Link className="faint text-xs underline" href={`/app/employees/${id}/exit`}>Back to the exit</Link>
        </div>
      </div>
    </>
  );
}
