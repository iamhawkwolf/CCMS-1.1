import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { linkState } from "@/lib/docs/rules";
import { moduleOn } from "@/lib/hr/gate";
import { isoDate } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";
import { CATEGORIES, CATEGORY_LABEL, PERSONAL_CATEGORIES, expiryState } from "@/lib/vault/rules";
import { docFor } from "@/lib/vault/service";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { Badge, Card, Field, PageHeader, fmtDate } from "@/components/ui";
import { binAction, createLinkAction, newVersionAction, restoreAction, revokeLinkAction, updateDocAction } from "../actions";

export const metadata: Metadata = { title: "Document" };

const kb = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function VaultDocPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const doc = await docFor(db, ctx, id, { deleted: true });
  if (!doc) notFound();
  if (!(await moduleOn(ctx, "document_vault", doc.clientId))) return <ModuleOff name="The document vault" />;
  const canManage = can(ctx.role, "vault.manage");
  const [links, access, people] = await Promise.all([
    db.vaultLink.findMany({ where: { docId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.vaultAccess.findMany({ where: { docId: id }, orderBy: { at: "desc" }, take: 50 }),
    db.user.findMany({ where: { consultancyId: ctx.consultancyId }, select: { id: true, name: true } }),
  ]);
  const who = new Map(people.map((u) => [u.id, u.name]));
  const now = new Date();
  const today = istToday(now);
  const st = expiryState(doc.expiresOn, today);
  const binned = !!doc.deletedAt;
  const personal = PERSONAL_CATEGORIES.includes(doc.category);

  return (
    <>
      <PageHeader eyebrow={`${doc.client.name}${doc.employee ? ` · ${doc.employee.name}` : ""}`} title={doc.title} back="/app/vault">
        <Badge tone="dim">{CATEGORY_LABEL[doc.category]}</Badge>
        {binned && <Badge tone="red">In the bin</Badge>}
        {st === "expired" && <Badge tone="red">Expired</Badge>}
        {st === "soon" && <Badge tone="red">Expires soon</Badge>}
        {doc.clientVisible && <Badge tone="blue">Client can see</Badge>}
      </PageHeader>
      {binned && (
        <div className="mb-4 flex items-center gap-3"><p className="dim text-sm">This document is in the bin. Its files are kept until it is deleted for good.</p>{canManage && <form action={restoreAction.bind(null, id)}><button className="btn btn-sm btn-primary" type="submit">Restore</button></form>}</div>
      )}

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Versions</h2>
            <table className="table">
              <thead><tr><th>Version</th><th>File</th><th>Size</th><th>Added</th><th>By</th><th /></tr></thead>
              <tbody>
                {doc.versions.map((v) => (
                  <tr key={v.id}>
                    <td>v{v.version}{v.version === doc.currentVersion && <> <Badge tone="green">Current</Badge></>}</td>
                    <td>{v.fileName}{v.note && <div className="faint text-xs">{v.note}</div>}</td>
                    <td>{kb(v.size)}</td><td>{fmtDate(v.createdAt)}</td><td>{v.uploadedByLabel ?? who.get(v.uploadedById ?? "") ?? ""}</td>
                    <td className="flex gap-2"><a className="btn btn-sm" href={`/api/vault/${id}?v=${v.version}`} target="_blank" rel="noreferrer">Open</a><a className="btn btn-sm" href={`/api/vault/${id}?v=${v.version}&download=1`}>Download</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {canManage && !binned && (
              <div className="mt-4">
                <h3 className="h-section mb-2 text-base">Replace with a new version</h3>
                <ActionForm action={newVersionAction.bind(null, id)} submit="Upload new version" encType="multipart/form-data" resetOnOk>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="New file"><input className="input" type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg,.docx,.doc,.xlsx,.xls,.csv" /></Field>
                    <Field label="What changed"><input className="input" name="note" maxLength={200} placeholder="Renewed for 2027" /></Field>
                  </div>
                </ActionForm>
              </div>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Who opened it</h2>
            {access.length === 0 ? <p className="faint text-sm">Nobody has opened it yet. Every open and download is logged here.</p> : (
              <table className="table">
                <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
                <tbody>
                  {access.map((a) => (
                    <tr key={a.id}><td>{a.at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</td><td>{a.linkId ? "Someone with a link" : (who.get(a.userId ?? "") ?? "A client user")}</td><td>{a.action === "download" ? "Downloaded" : a.action === "link_view" ? "Opened by link" : "Opened"}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-5">
          {canManage && !binned && (
            <Card>
              <h2 className="h-section mb-3">Details</h2>
              <ActionForm action={updateDocAction.bind(null, id)} submit="Save details">
                <Field label="Title"><input className="input" name="title" defaultValue={doc.title} required maxLength={150} /></Field>
                <Field label="Category"><select className="input" name="category" defaultValue={doc.category}>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></Field>
                <Field label="Expires on" hint="Reminders go out 30 days, 7 days, 1 day and on the day"><input className="input" type="date" name="expiresOn" defaultValue={doc.expiresOn ? isoDate(doc.expiresOn) : ""} /></Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="clientVisible" defaultChecked={doc.clientVisible} /> Show to the client in their portal</label>
                {personal && <p className="faint text-xs">ID, education, previous employment, bank and background papers can never be shown to the client.</p>}
              </ActionForm>
            </Card>
          )}

          <Card>
            <h2 className="h-section mb-1">Share by link</h2>
            <p className="faint mb-3 text-xs">Anyone with the link can read the current version until it expires or you withdraw it. Each open is logged.</p>
            {canManage && !binned && (
              <ActionForm action={createLinkAction.bind(null, id)} submit="Make a link" className="mb-4 grid gap-2">
                <div className="grid gap-2 sm:grid-cols-2">
                  <select className="input" name="days" defaultValue="7" aria-label="Valid for"><option value="1">Valid for 1 day</option><option value="7">Valid for 7 days</option><option value="30">Valid for 30 days</option></select>
                  <input className="input" name="label" placeholder="Who is it for? (optional)" maxLength={80} aria-label="Label" />
                </div>
              </ActionForm>
            )}
            {links.length === 0 ? <p className="faint text-sm">No links yet.</p> : (
              <ul className="grid gap-2 text-sm">
                {links.map((l) => {
                  const s = linkState(l, now);
                  return (
                    <li key={l.id} className="glass-flat flex flex-wrap items-center justify-between gap-2 p-2.5">
                      <span>{l.label ?? "Link"} <Badge tone={s === "active" ? "green" : "dim"}>{s === "active" ? `Until ${fmtDate(l.expiresAt)}` : s === "expired" ? "Expired" : "Withdrawn"}</Badge> <span className="faint text-xs">{l.viewCount} open{l.viewCount === 1 ? "" : "s"}</span></span>
                      {canManage && s === "active" && <form action={revokeLinkAction.bind(null, l.id)}><button className="btn btn-sm" type="submit">Withdraw</button></form>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {canManage && !binned && (
            <Card>
              <h2 className="h-section mb-2">Bin</h2>
              <p className="faint mb-3 text-xs">Moving it to the bin hides it and stops its links. You can restore it; only an admin can delete it for good.</p>
              <form action={binAction.bind(null, id)}><button className="btn btn-sm btn-danger" type="submit">Move to bin</button></form>
            </Card>
          )}
          <Link href={`/app/vault?client=${doc.clientId}`} className="faint text-xs underline">All of {doc.client.name}&rsquo;s documents</Link>
        </div>
      </div>
    </>
  );
}
