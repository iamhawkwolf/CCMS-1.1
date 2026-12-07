import type { Metadata } from "next";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { REGISTRATION_KINDS, REGISTRATION_LABEL, RENEWAL_LEAD_DAYS, isRegistrationKind, registrationState } from "@/lib/compliance/registrations";
import { isoDate } from "@/lib/hr/dates";
import { moduleOn } from "@/lib/hr/gate";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { ComplianceTabs } from "@/components/compliance-tabs";
import { ModuleOff } from "@/components/people-tabs";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";
import { addRegistrationAction, removeRegistrationAction, saveOptionsAction, updateRegistrationAction } from "../actions";

export const metadata: Metadata = { title: "Licences and options" };

function RegFields({ r }: { r?: { kind: string; number: string | null; issuedOn: Date | null; expiresOn: Date; note: string | null } }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Kind"><select className="input" name="kind" defaultValue={r?.kind ?? "SHOPS_EST"}>{REGISTRATION_KINDS.map((k) => <option key={k} value={k}>{REGISTRATION_LABEL[k]}</option>)}</select></Field>
      <Field label="Number (optional)"><input className="input" name="number" maxLength={60} defaultValue={r?.number ?? ""} /></Field>
      <Field label="Issued on (optional)"><input className="input" type="date" name="issuedOn" defaultValue={r?.issuedOn ? isoDate(r.issuedOn) : ""} /></Field>
      <Field label="Runs out on"><input className="input" type="date" name="expiresOn" required defaultValue={r ? isoDate(r.expiresOn) : ""} /></Field>
      <div className="sm:col-span-2"><Field label="Note (optional)"><input className="input" name="note" maxLength={300} defaultValue={r?.note ?? ""} /></Field></div>
    </div>
  );
}

export default async function RegistrationsPage() {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "compliance_calendar"))) return <ModuleOff name="The compliance calendar" />;
  const today = istToday(new Date());
  const clients = await db.client.findMany({
    where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" },
    select: { id: true, name: true, complianceOption: true, registrations: { orderBy: { expiresOn: "asc" } } },
  });

  return (
    <>
      <PageHeader eyebrow="Compliance" title="Licences and options" />
      <ComplianceTabs active="registrations" />
      <p className="dim mb-5 max-w-3xl text-sm">Record each client&apos;s licences and registrations with the day they run out: a renewal task is set up {RENEWAL_LEAD_DAYS} days before and reminders go to the owner (and the admins when it is late). Switch on the extra reminders a client needs: minimum wage revisions, the yearly bonus and the five-year gratuity milestone.</p>

      {clients.length === 0 ? <Empty title="No clients yet" hint="Add a client first." /> : (
        <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
          <div className="grid content-start gap-4">
            {clients.map((c) => (
              <Card key={c.id}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="h-section">{c.name}</h2>
                  <form action={saveOptionsAction.bind(null, c.id)} className="flex flex-wrap items-center gap-3 text-sm">
                    <label className="flex items-center gap-1"><input type="checkbox" name="minWage" defaultChecked={!!c.complianceOption?.minWage} /> Minimum wage checks</label>
                    <label className="flex items-center gap-1"><input type="checkbox" name="bonus" defaultChecked={!!c.complianceOption?.bonus} /> Yearly bonus</label>
                    <label className="flex items-center gap-1"><input type="checkbox" name="gratuity" defaultChecked={!!c.complianceOption?.gratuity} /> Gratuity milestones</label>
                    <button className="btn btn-sm" type="submit">Save</button>
                  </form>
                </div>
                {c.registrations.length === 0 ? <p className="dim mt-3 text-sm">No licences recorded.</p> : (
                  <table className="table mt-3">
                    <thead><tr><th>Licence</th><th>Runs out</th><th /></tr></thead>
                    <tbody>
                      {c.registrations.map((r) => {
                        const st = registrationState(r.expiresOn, today);
                        return (
                          <tr key={r.id}>
                            <td>{isRegistrationKind(r.kind) ? REGISTRATION_LABEL[r.kind] : r.kind}{r.number && <span className="faint text-xs"> {r.number}</span>}
                              <details className="mt-1"><summary className="faint cursor-pointer text-xs">Edit or remove</summary>
                                <div className="mt-2 grid gap-2">
                                  <ActionForm action={updateRegistrationAction.bind(null, r.id)} submit="Save"><RegFields r={r} /></ActionForm>
                                  <form action={removeRegistrationAction.bind(null, r.id)}><button className="btn btn-sm btn-danger" type="submit">Remove</button></form>
                                </div>
                              </details>
                            </td>
                            <td><div>{fmtDate(r.expiresOn)}</div><Badge tone={st.state === "ok" ? "green" : "red"}>{st.state === "expired" ? `Expired ${-st.days}d ago` : `${st.days}d left`}</Badge></td>
                            <td />
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </Card>
            ))}
          </div>
          <Card className="content-start">
            <h2 className="h-section mb-3">Add a licence</h2>
            <ActionForm action={addRegistrationAction} submit="Add licence" resetOnOk>
              <Field label="Client"><select className="input" name="clientId" required>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <RegFields />
            </ActionForm>
          </Card>
        </div>
      )}
    </>
  );
}
