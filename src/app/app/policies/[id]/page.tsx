import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { isoDate } from "@/lib/hr/dates";
import { reviewState } from "@/lib/hr/policy";
import { templateByKey } from "@/lib/hr/policy-templates";
import { policyFull } from "@/lib/hr/policy-service";
import { istToday } from "@/lib/time";
import { db } from "@/lib/db";
import { ActionForm } from "@/components/action-form";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { PolicyDetailFields } from "@/components/policy-fields";
import { PolicyTabs } from "@/components/policy-tabs";
import { SendForAck } from "@/components/policy-send";
import { Badge, Card, Field, PageHeader, fmtDate } from "@/components/ui";
import { addVersionAction, archivePolicyAction, sendAckAction } from "../actions";

export const metadata: Metadata = { title: "Policy" };

export default async function PolicyPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const p = await policyFull(db, ctx, id);
  if (!p || !p.versions[0]) notFound();
  if (!(await moduleOn(ctx, "policies", p.clientId))) return <ModuleOff name="Policies and handbook" />;
  const canManage = can(ctx.role, "employees.manage");
  const today = istToday(new Date());
  const cur = p.versions[0];
  const t = templateByKey(p.templateKey);
  const rv = reviewState(cur.reviewedOn ? isoDate(cur.reviewedOn) : null, today);
  const values = (cur.values && typeof cur.values === "object" ? cur.values : {}) as Record<string, string>;
  const file = (v: string) => `/app/policies/file?kind=policy&v=${v}`;
  const effDefault = isoDate(today);

  return (
    <>
      <PageHeader eyebrow={`${p.client.name} · Policy`} title={p.title} back="/app/policies">
        <Badge tone="blue">Version {cur.version}</Badge>
        <Badge tone={rv.tone}>{rv.state === "ok" ? rv.label : rv.state === "needed" ? "Not checked by a lawyer" : rv.label}</Badge>
        {p.archivedAt && <Badge tone="dim">Archived</Badge>}
      </PageHeader>
      <PeopleTabs ctx={ctx} active="policies" />
      <PolicyTabs active="policies" />

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
              <h2 className="h-section">Current version</h2>
              <a className="btn btn-sm btn-primary" href={file(cur.id)} target="_blank" rel="noreferrer">Open the PDF</a>
            </div>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              <div><dt className="faint text-xs">Takes effect</dt><dd>{fmtDate(cur.effectiveFrom)}</dd></div>
              <div><dt className="faint text-xs">Saved</dt><dd>{fmtDate(cur.createdAt)}</dd></div>
              <div><dt className="faint text-xs">Wording checked by a lawyer</dt><dd>{cur.reviewedOn ? fmtDate(cur.reviewedOn) : "Not yet"}</dd></div>
            </dl>
            {!cur.reviewedOn && <p className="mt-3 text-sm"><Badge tone="red">Legal review needed before client use</Badge> <span className="faint text-xs">The PDF carries a "not checked by a lawyer" line until you record the date it was checked in a new version.</span></p>}
            {cur.note && <p className="dim mt-2 text-sm">Note: {cur.note}</p>}
          </Card>

          {canManage && !p.archivedAt && (
            <Card>
              <h2 className="h-section mb-1">Make a new version</h2>
              <p className="dim mb-3 text-sm">The earlier versions and their PDFs stay on record. Anyone who acknowledged an earlier version is asked again only if you send the new one.</p>
              {t && (
                <details className="mb-3"><summary className="btn btn-sm">Change the details</summary>
                  <ActionForm action={addVersionAction.bind(null, p.id, p.clientId, "details")} submit="Save as a new version" className="mt-3 grid gap-3">
                    <PolicyDetailFields fields={t.fields} values={values} />
                    <VersionFields effective={effDefault} reviewedOn={cur.reviewedOn ? isoDate(cur.reviewedOn) : ""} />
                  </ActionForm>
                </details>
              )}
              <details><summary className="btn btn-sm">Edit the wording</summary>
                <ActionForm action={addVersionAction.bind(null, p.id, p.clientId, "text")} submit="Save as a new version" className="mt-3 grid gap-3">
                  <Field label="Policy text" hint="Headings start with ##, bullets with -, numbered items with 1. Use {{company}}, {{effective}} and {{version}} to fill those in.">
                    <textarea className="input font-mono text-xs" name="body" rows={22} maxLength={60000} defaultValue={cur.body} required />
                  </Field>
                  <VersionFields effective={effDefault} reviewedOn={cur.reviewedOn ? isoDate(cur.reviewedOn) : ""} />
                </ActionForm>
              </details>
            </Card>
          )}

          <Card>
            <h2 className="h-section mb-3">Version history</h2>
            <table className="table">
              <thead><tr><th>Version</th><th>Takes effect</th><th>Saved</th><th>What changed</th><th>Checked</th><th /></tr></thead>
              <tbody>
                {p.versions.map((v) => (
                  <tr key={v.id}>
                    <td className="font-semibold">{v.version}</td><td>{fmtDate(v.effectiveFrom)}</td><td>{fmtDate(v.createdAt)}</td><td>{v.note ?? ""}</td><td>{v.reviewedOn ? fmtDate(v.reviewedOn) : "Not yet"}</td>
                    <td className="text-right"><a className="underline" href={file(v.id)} target="_blank" rel="noreferrer">PDF</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Send to employees</h2>
            {p.archivedAt ? <p className="faint text-sm">Restore the policy to send it.</p> : (
              <SendForAck action={sendAckAction.bind(null, "policy", cur.id, p.clientId)} reviewed={!!cur.reviewedOn} issues={cur.issues} canManage={canManage} noun="policy" />
            )}
          </Card>
          {canManage && (
            <form action={archivePolicyAction.bind(null, p.id, p.clientId, !p.archivedAt)}><button className="faint text-xs underline" type="submit">{p.archivedAt ? "Restore this policy" : "Archive this policy"}</button></form>
          )}
        </div>
      </div>
    </>
  );
}

function VersionFields({ effective, reviewedOn }: { effective: string; reviewedOn: string }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Takes effect on"><input className="input" type="date" name="effectiveFrom" required defaultValue={effective} /></Field>
        <Field label="Checked by a lawyer on" hint="Empty means not checked"><input className="input" type="date" name="reviewedOn" defaultValue={reviewedOn} /></Field>
      </div>
      <Field label="What changed"><input className="input" name="note" maxLength={300} placeholder="Earned leave raised from 12 to 15 days" /></Field>
    </>
  );
}
