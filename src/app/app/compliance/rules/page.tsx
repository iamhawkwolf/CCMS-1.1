import type { Metadata } from "next";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { chains, describeFrequency, frequencyForm, rateLines, toRule } from "@/lib/compliance/library";
import { isPlatformOwner, platformOwnerEmails } from "@/lib/compliance/platform";
import { affectedClients, librarySource, loadRules } from "@/lib/compliance/rules-service";
import { ALL_STATES, KINDS, KIND_LABEL, type ComplianceRule } from "@/lib/compliance/rules";
import { moduleOn } from "@/lib/hr/gate";
import { isoDate } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { ComplianceTabs } from "@/components/compliance-tabs";
import { ModuleOff } from "@/components/people-tabs";
import { Badge, Card, ErrorLine, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { addVersionAction, editVersionAction, importStarterAction, retireVersionAction } from "../actions";

export const metadata: Metadata = { title: "Compliance rules" };

function RuleFields({ r, locked }: { r?: ComplianceRule; locked?: boolean }) {
  const f = r ? frequencyForm(r.frequency) : { type: "MONTHLY", day: "15", month: "", slots: "" };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {!r && (
        <>
          <Field label="Kind"><select className="input" name="kind" defaultValue="PT">{KINDS.filter((k) => k !== "LICENCE").map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></Field>
          <Field label="State"><select className="input" name="state" defaultValue="*"><option value="*">All states</option>{Object.entries(ALL_STATES).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></Field>
          <Field label="Rule code" hint="Only when a kind has more than one rule, such as TDS_RETURN"><input className="input" name="code" maxLength={30} placeholder="same as the kind" /></Field>
        </>
      )}
      <div className={r ? "sm:col-span-2" : ""}><Field label="Title"><input className="input" name="title" required maxLength={100} defaultValue={r?.title ?? ""} placeholder="Professional Tax (Kerala)" /></Field></div>
      <Field label="Takes effect on" hint="Filings falling due on or after this day use it"><input className="input" type="date" name="effectiveFrom" required defaultValue={r?.effectiveFrom ? isoDate(r.effectiveFrom) : ""} disabled={locked} /></Field>
      <Field label="Falls due"><select className="input" name="type" defaultValue={f.type} disabled={locked}>
        <option value="MONTHLY">Monthly, on a day of the next month</option><option value="MONTHLY_END">Monthly, on the last day of the month</option><option value="YEARLY">Once a year</option>
        <option value="HALF_YEARLY">Twice a year</option><option value="QUARTERLY">Each quarter (up to four dates)</option>
      </select></Field>
      <Field label="Day" hint="Monthly: day of next month. Yearly: day of the month"><input className="input" name="day" inputMode="numeric" defaultValue={f.day} disabled={locked} /></Field>
      <Field label="Month (yearly only)" hint="1 to 12"><input className="input" name="month" inputMode="numeric" defaultValue={f.month} disabled={locked} /></Field>
      <div className="sm:col-span-2"><Field label="Dates (twice a year or quarterly)" hint='Like "30 Sep, 31 Mar"'><input className="input" name="slots" defaultValue={f.slots} disabled={locked} /></Field></div>
      <div className="sm:col-span-2"><Field label="Rates and notes for staff" hint="One per line: Label | value"><textarea className="input" name="rates" rows={3} defaultValue={rateLines(r?.rates ?? [])} /></Field></div>
      <Field label="Source (notification or circular)"><input className="input" name="source" maxLength={200} defaultValue={r?.source ?? ""} /></Field>
      <Field label="Note"><input className="input" name="note" maxLength={500} defaultValue={r?.note ?? ""} /></Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="verified" defaultChecked={r?.verified ?? false} /> Checked against the notification (dates and rates)</label>
    </div>
  );
}

export default async function RulesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "compliance_calendar"))) return <ModuleOff name="The compliance calendar" />;
  const { error } = await searchParams;
  const owner = isPlatformOwner(ctx);
  const today = istToday(new Date());

  const [source, rows, changes, mine] = await Promise.all([
    librarySource(),
    db.complianceRuleDef.findMany({ where: { active: true } }),
    db.complianceRuleChange.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
    db.client.findMany({ where: { ...clientScope(ctx), active: true }, select: { id: true } }),
  ]);
  const mineIds = new Set(mine.map((c) => c.id));
  const rules: ComplianceRule[] = source === "library" ? rows.map((r) => toRule(r)).filter((r): r is ComplianceRule => !!r) : await loadRules();
  const groups = chains(rules);
  const affected = new Map<string, string[]>();
  for (const c of changes) affected.set(c.id, (await affectedClients(db, c.kind, c.state)).filter((x) => x.consultancyId === ctx.consultancyId && mineIds.has(x.id)).map((x) => x.name));

  return (
    <>
      <PageHeader eyebrow="Compliance" title="Compliance rules" />
      <ComplianceTabs active="rules" />
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="mb-5 grid max-w-4xl gap-3">
        <Notice>
          The statutory dates and rates behind every client&apos;s calendar. A change is added as a new version with a start date, so filings already due or filed keep their dates and only those still to come move.
          {source === "starter" ? " These are the starter rules: nobody has checked them against the state notifications yet, so confirm each date with your CA." : ""}
        </Notice>
        {!owner && <p className="dim text-sm">The platform owner keeps these rules. If a date or rate looks wrong, tell them.{platformOwnerEmails().length === 0 ? " (No platform owner is set: add PLATFORM_ADMIN_EMAILS to the server settings to be able to edit.)" : ""}</p>}
      </div>

      {owner && source === "starter" && (
        <Card className="mb-5 max-w-4xl">
          <h2 className="h-section mb-1">Start the library</h2>
          <p className="dim mb-3 text-sm">Copy the starter rules into the library so they can be checked, changed and versioned. Until then they cannot be edited.</p>
          <form action={importStarterAction}><button className="btn btn-primary" type="submit">Import the starter rules</button></form>
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-4">
          {groups.map((g) => (
            <Card key={g.key}>
              <h2 className="h-section">{KIND_LABEL[g.kind]} <span className="faint text-sm font-normal">· {g.state === "*" ? "All states" : ALL_STATES[g.state] ?? g.state}{g.code !== g.kind ? ` · ${g.code}` : ""}</span></h2>
              <div className="mt-3 grid gap-3">
                {g.versions.map((v, i) => {
                  const next = g.versions[i + 1];
                  const inForce = (!v.effectiveFrom || v.effectiveFrom.getTime() <= today.getTime()) && (!next?.effectiveFrom || next.effectiveFrom.getTime() > today.getTime());
                  const future = !!v.effectiveFrom && v.effectiveFrom.getTime() > today.getTime();
                  return (
                    <div key={v.id ?? i} className="glass-flat p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong>{v.title}</strong>
                        {inForce && <Badge tone="green">In force</Badge>}{future && <Badge tone="blue">Starts {fmtDate(v.effectiveFrom)}</Badge>}
                        {!inForce && !future && <Badge tone="dim">Replaced</Badge>}
                        {v.verified ? <Badge tone="green">Checked{v.verifiedOn ? ` ${fmtDate(v.verifiedOn)}` : ""}</Badge> : <Badge tone="red">Not yet checked</Badge>}
                      </div>
                      <div className="dim mt-1">{describeFrequency(v.frequency)}{v.effectiveFrom && !future ? `. From ${fmtDate(v.effectiveFrom)}` : ""}</div>
                      {(v.rates ?? []).length > 0 && <ul className="mt-1 grid gap-0.5">{v.rates!.map((r) => <li key={r.label}><span className="dim">{r.label}:</span> {r.value}</li>)}</ul>}
                      {v.note && <p className="faint mt-1 text-xs">{v.note}</p>}
                      {v.source && <p className="faint text-xs">Source: {v.source}</p>}
                      {owner && v.id && (
                        <details className="mt-2">
                          <summary className="faint cursor-pointer text-xs">Edit{future ? " or withdraw" : ""}</summary>
                          <div className="mt-2 grid gap-2">
                            {!future && <p className="faint text-xs">This version is already in force: its date and frequency are locked. To change them, add a newer version.</p>}
                            <ActionForm action={editVersionAction.bind(null, v.id)} submit="Save changes"><RuleFields r={v} locked={!future} /></ActionForm>
                            {future && <form action={retireVersionAction.bind(null, v.id)}><button className="btn btn-sm btn-danger" type="submit">Withdraw this version</button></form>}
                          </div>
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>

        <div className="grid content-start gap-5">
          {owner && source === "library" && (
            <Card>
              <h2 className="h-section mb-1">Add a rule or a new version</h2>
              <p className="dim mb-3 text-sm">Use the same kind, state and code as an existing rule to add a newer version of it. Saving tells the admins of every affected client and moves their filings still to come.</p>
              <ActionForm action={addVersionAction} submit="Save version" resetOnOk><RuleFields /></ActionForm>
            </Card>
          )}
          <Card>
            <h2 className="h-section mb-3">Recent changes</h2>
            {changes.length === 0 ? <p className="dim text-sm">No changes recorded yet.</p> : (
              <ul className="grid gap-3 text-sm">
                {changes.map((c) => {
                  const names = affected.get(c.id) ?? [];
                  return (
                    <li key={c.id}>
                      <div><Badge tone="dim">{c.action.toLowerCase()}</Badge> {c.summary}</div>
                      <div className="faint text-xs">{fmtDate(c.createdAt)} · {c.state === "*" ? "all states" : c.state} · {c.affectedClients} client{c.affectedClients === 1 ? "" : "s"} affected across all accounts{names.length ? `. Yours: ${names.join(", ")}` : ". None of yours"}</div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
