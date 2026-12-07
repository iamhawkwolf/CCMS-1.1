import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { ACCESS_ACTIONS, CONSENT_PURPOSES, SUBJECT_KINDS } from "@/lib/privacy/rules";
import { accessLog, consentRegister, findPeople, requestLog, retentionRules } from "@/lib/privacy/service";
import { eraseAction, saveRetentionAction, storageAction, withdrawAction } from "./actions";

export const metadata: Metadata = { title: "Privacy and data" };

const TABS = [["requests", "Erase or export"], ["consent", "Consent register"], ["retention", "Retention"], ["access", "Access log"], ["storage", "Client storage"]] as const;
type SP = { tab?: string; q?: string; kind?: string; id?: string; action?: string; before?: string };

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireCan("privacy.manage");
  const sp = await searchParams;
  const tab = TABS.some(([t]) => t === sp.tab) ? sp.tab! : "requests";
  return (
    <>
      <PageHeader eyebrow="Settings" title="Privacy and data" back="/app/settings" />
      <nav className="tabs mb-5" aria-label="Privacy">{TABS.map(([t, l]) => <Link key={t} href={`/app/privacy?tab=${t}`} className="tab" aria-current={tab === t ? "page" : undefined}>{l}</Link>)}</nav>
      {tab === "requests" && <Requests ctx={ctx} sp={sp} />}
      {tab === "consent" && <Consent ctx={ctx} sp={sp} />}
      {tab === "retention" && <Retention ctx={ctx} />}
      {tab === "access" && <Access ctx={ctx} sp={sp} />}
      {tab === "storage" && <Storage ctx={ctx} />}
    </>
  );
}

type Ctx = Awaited<ReturnType<typeof requireCan>>;

async function Requests({ ctx, sp }: { ctx: Ctx; sp: SP }) {
  const [people, log] = await Promise.all([sp.q ? findPeople(db, ctx, sp.q) : Promise.resolve([]), requestLog(db, ctx, 30)]);
  const chosen = people.find((p) => p.id === sp.id && p.kind === sp.kind) ?? null;
  return (
    <div className="grid gap-5">
      <Card>
        <h2 className="h-section mb-2">Find the person</h2>
        <form className="flex flex-wrap items-end gap-3" method="get">
          <input type="hidden" name="tab" value="requests" />
          <div className="min-w-56 flex-1"><Field label="Name, email or phone" hint="At least 3 characters. Candidates and employees of the clients you can see."><input className="input" name="q" defaultValue={sp.q ?? ""} /></Field></div>
          <button className="btn btn-sm" type="submit">Search</button>
        </form>
        {sp.q && people.length === 0 && <p className="dim mt-3 text-sm">Nobody matches.</p>}
        {people.length > 0 && (
          <ul className="mt-3 grid gap-2 text-sm">
            {people.map((p) => <li key={p.kind + p.id} className="flex flex-wrap items-center justify-between gap-2"><span><strong>{p.name}</strong> <span className="dim">{p.detail}</span></span><Link className="btn btn-sm" href={`/app/privacy?tab=requests&q=${encodeURIComponent(sp.q ?? "")}&kind=${p.kind}&id=${p.id}`}>Choose</Link></li>)}
          </ul>
        )}
      </Card>
      {chosen && (
        <Card>
          <h2 className="h-section mb-1">{chosen.name}</h2>
          <p className="dim mb-3 text-sm">{chosen.detail}</p>
          <div className="mb-4"><a className="btn btn-sm" href={`/api/privacy/export?kind=${chosen.kind}&id=${chosen.id}`}>Download their data (JSON)</a></div>
          <h3 className="h-section mb-1">Erase on request</h3>
          <p className="dim mb-3 text-sm">{chosen.kind === "CANDIDATE" ? "Deletes the profile, its history, interviews, the resume file, messages sent to them and their consent records." : "Removes personal details, documents and files, notes and messages. Dates, job and pay history stay (payroll and filings depend on them) under the name “Former employee (erased)”. Their candidate profile, if any, is deleted too."} It cannot be undone. Only a log entry with initials and the reason is kept.</p>
          <ActionForm action={eraseAction} submit="Erase permanently" danger>
            <input type="hidden" name="kind" value={chosen.kind} /><input type="hidden" name="id" value={chosen.id} />
            <Field label="Why (for the log)"><input className="input" name="reason" required placeholder="Asked in writing on 4 December" /></Field>
            <Field label="Type ERASE to confirm"><input className="input" name="confirm" autoComplete="off" /></Field>
          </ActionForm>
        </Card>
      )}
      <Card>
        <h2 className="h-section mb-2">Requests handled</h2>
        {log.length === 0 ? <p className="dim text-sm">None yet.</p> : (
          <table className="table"><thead><tr><th>When</th><th>What</th><th>Who (initials)</th><th>Reason</th></tr></thead><tbody>
            {log.map((r) => <tr key={r.id}><td>{fmtDate(r.doneAt)}</td><td>{r.kind.toLowerCase()} · {r.subjectKind.toLowerCase().replace("_", " ")}</td><td>{r.maskedLabel}</td><td className="dim">{r.reason ?? ""}</td></tr>)}
          </tbody></table>
        )}
      </Card>
    </div>
  );
}

async function Consent({ ctx, sp }: { ctx: Ctx; sp: SP }) {
  const rows = await consentRegister(db, ctx, { q: sp.q, kind: SUBJECT_KINDS.includes(sp.kind as never) ? sp.kind : undefined });
  return (
    <Card>
      <form className="mb-4 flex flex-wrap items-end gap-3" method="get">
        <input type="hidden" name="tab" value="consent" />
        <div className="min-w-48"><Field label="Name"><input className="input" name="q" defaultValue={sp.q ?? ""} /></Field></div>
        <Field label="Kind"><select className="input" name="kind" defaultValue={sp.kind ?? ""}><option value="">All</option>{SUBJECT_KINDS.map((k) => <option key={k} value={k}>{k.toLowerCase().replace("_", " ")}</option>)}</select></Field>
        <button className="btn btn-sm" type="submit">Filter</button>
      </form>
      {rows.length === 0 ? <Empty title="No consents recorded yet" hint="They are recorded when someone uses an upload link that shows the consent line." /> : (
        <table className="table"><thead><tr><th>Person</th><th>Agreed to</th><th>When</th><th>How</th><th>Wording</th><th /></tr></thead><tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td>{c.subjectLabel} <span className="faint text-xs">{c.subjectKind.toLowerCase().replace("_", " ")}</span></td>
              <td>{(CONSENT_PURPOSES as Record<string, string>)[c.purpose] ?? c.purpose}</td>
              <td>{fmtDate(c.givenAt)}</td><td>{c.source.replace("_", " ")}</td><td className="faint">{c.textVersion}</td>
              <td>{c.withdrawnAt ? <Badge tone="red">withdrawn {fmtDate(c.withdrawnAt)}</Badge> : <form action={withdrawAction}><input type="hidden" name="id" value={c.id} /><button className="btn btn-sm" type="submit">Mark withdrawn</button></form>}</td>
            </tr>
          ))}
        </tbody></table>
      )}
    </Card>
  );
}

async function Retention({ ctx }: { ctx: Ctx }) {
  const rules = await retentionRules(db, ctx);
  return (
    <Card>
      <p className="dim mb-4 text-sm">A daily job removes records older than the period you set. Deleting people is switched off until you turn it on. The built-in periods are suggestions, not legal advice: check them with your adviser.</p>
      <ActionForm action={saveRetentionAction} className="grid gap-4">
        {rules.map((r) => (
          <fieldset key={r.key} className="glass-flat grid gap-2 p-4">
            <legend className="h-section px-1">{r.label}</legend>
            <p className="dim text-xs">{r.help} At the end: {r.action === "delete" ? "deleted" : "personal details removed"}.</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={`on_${r.key}`} defaultChecked={r.enabled} /> Remove automatically</label>
            <label className="flex items-center gap-2 text-sm">after <input className="input w-24" type="number" name={`months_${r.key}`} min={r.minMonths} max={240} defaultValue={r.months} /> months (at least {r.minMonths})</label>
          </fieldset>
        ))}
      </ActionForm>
    </Card>
  );
}

async function Access({ ctx, sp }: { ctx: Ctx; sp: SP }) {
  const before = sp.before && !Number.isNaN(Date.parse(sp.before)) ? new Date(sp.before) : null;
  const { items, next } = await accessLog(db, ctx, { action: sp.action, before });
  return (
    <Card>
      <form className="mb-4 flex flex-wrap items-end gap-3" method="get">
        <input type="hidden" name="tab" value="access" />
        <Field label="What"><select className="input" name="action" defaultValue={sp.action ?? ""}><option value="">Everything sensitive</option>{Object.entries(ACCESS_ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <button className="btn btn-sm" type="submit">Filter</button>
      </form>
      {items.length === 0 ? <Empty title="Nothing recorded" /> : (
        <table className="table"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Record</th></tr></thead><tbody>
          {items.map((i) => <tr key={i.id}><td>{fmtDate(i.at)}</td><td>{i.who}</td><td>{ACCESS_ACTIONS[i.action] ?? i.action}</td><td className="faint">{i.entity}{i.entityId ? ` ${i.entityId.slice(-6)}` : ""}</td></tr>)}
        </tbody></table>
      )}
      {next && <p className="mt-4 text-center"><Link className="btn btn-sm" href={`/app/privacy?tab=access&before=${encodeURIComponent(next.toISOString())}${sp.action ? `&action=${sp.action}` : ""}`}>Older</Link></p>}
    </Card>
  );
}

async function Storage({ ctx }: { ctx: Ctx }) {
  const clients = await db.client.findMany({ where: { consultancyId: ctx.consultancyId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, storageMode: true } });
  return (
    <Card>
      <p className="dim mb-4 text-sm">A client whose files live on the client's own storage is never sent to a third-party AI service: any feature that would do that checks this setting first and refuses. Leave it on shared unless the client has asked for this.</p>
      {clients.length === 0 ? <Empty title="No clients yet" /> : (
        <ul className="grid gap-2 text-sm">
          {clients.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3">
              <span><strong>{c.name}</strong> {c.storageMode === "OWN" ? <Badge tone="blue">own storage, no outside AI</Badge> : <span className="faint">shared</span>}</span>
              <form action={storageAction}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="mode" value={c.storageMode === "OWN" ? "SHARED" : "OWN"} /><button className="btn btn-sm" type="submit">{c.storageMode === "OWN" ? "Switch to shared" : "Mark as own storage"}</button></form>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
