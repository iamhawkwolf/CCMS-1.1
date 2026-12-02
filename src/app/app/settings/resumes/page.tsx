import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/context";
import { ocrConfig } from "@/lib/resume/ocr";
import { aiReaderName } from "@/lib/resume/ai-read";
import { Badge, Card, ErrorLine, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { addConnection, clearCorrections, removeConnection, setKeepCorrections } from "./actions";

export const metadata: Metadata = { title: "Resume reading" };

export default async function ResumeSettings({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const ctx = await requireAdmin();
  const { error, notice } = await searchParams;
  const [biz, conns, clients, kept] = await Promise.all([
    db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId }, select: { keepCorrections: true } }),
    // Only what is safe to show: never the keys, not even encrypted.
    db.storageConnection.findMany({ where: { consultancyId: ctx.consultancyId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, endpoint: true, bucket: true, prefix: true, clientId: true, createdAt: true } }),
    db.client.findMany({ where: { consultancyId: ctx.consultancyId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.resumeCorrection.count({ where: { consultancyId: ctx.consultancyId } }),
  ]);
  const keyOk = (process.env.ENCRYPTION_KEY ?? "").length >= 16;
  const ocrOn = ocrConfig() !== null;
  const clientName = new Map(clients.map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader eyebrow="Settings" title="Resume reading and client storage" back="/app/settings" />
      {error && <ErrorLine>{error}</ErrorLine>}
      {notice && <div className="mb-4"><Notice tone="blue">{notice}</Notice></div>}

      <div className="grid max-w-4xl gap-5">
        <Card>
          <h2 className="h-section mb-3">How resumes are read</h2>
          <dl className="grid gap-2 text-sm">
            <div className="flex justify-between gap-4"><dt className="faint">Reading text (PDF and Word)</dt><dd><Badge tone="green">On, on our own server</Badge></dd></div>
            <div className="flex justify-between gap-4"><dt className="faint">Full read of every page (AI)</dt><dd>{aiReaderName() ? <Badge tone="blue">On ({aiReaderName() === "gemini" ? "Gemini" : "Claude"}): uploaded resumes are read by an outside reader</Badge> : <Badge tone="dim">Off: the built-in reader is used (it reads every page by rules)</Badge>}</dd></div>
            <div className="flex justify-between gap-4"><dt className="faint">Scanned resumes (OCR)</dt><dd>{ocrOn ? <Badge tone="blue">On: scans are sent to an outside reader</Badge> : <Badge tone="dim">Off: scans are filled in by hand</Badge>}</dd></div>
            <div className="flex justify-between gap-4"><dt className="faint">Key for client storage passwords</dt><dd>{keyOk ? <Badge tone="green">Set</Badge> : <Badge tone="red">Not set (ENCRYPTION_KEY)</Badge>}</dd></div>
          </dl>
          <p className="faint mt-3 text-xs">Scan reading is switched on by the server settings (OCR_PROVIDER and ANTHROPIC_API_KEY), not here, because it sends the page images to a third party: add that to your privacy policy first. Resumes pulled from a client&apos;s own storage are never sent out, whatever is on.</p>
        </Card>

        <Card>
          <h2 className="h-section mb-1">Keep corrections as examples</h2>
          <p className="dim mb-3 text-sm">When a consultant corrects what the reader found, we can keep the before and after to build a better reader later. Only company, experience, pay, notice period, location, skills, education and employers: never names, phone numbers, emails or the resume itself.</p>
          <form action={setKeepCorrections} className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="keep" value="yes" defaultChecked={biz.keepCorrections} /> Keep corrections</label>
            <button className="btn btn-sm" type="submit">Save</button>
            <span className="faint text-xs">{kept} kept so far</span>
          </form>
          {kept > 0 && <form action={clearCorrections} className="mt-2"><button className="btn btn-sm btn-danger" type="submit">Delete the {kept} kept</button></form>}
        </Card>

        <Card>
          <h2 className="h-section mb-1">Client storage (S3-compatible)</h2>
          <p className="dim mb-4 text-sm">Connect a bucket a client keeps resumes in (AWS S3, MinIO, Cloudflare R2). We only read from it, and only from the folder you give. The access key and secret are checked once, then stored encrypted; they are never shown again.</p>
          {conns.length === 0 ? <p className="faint mb-4 text-sm">No connections yet.</p> : (
            <ul className="mb-4 grid gap-2">
              {conns.map((c) => (
                <li key={c.id} className="glass-flat flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <div className="font-semibold">{c.name}</div>
                    <div className="faint text-xs">{c.bucket}{c.prefix ? `/${c.prefix}` : ""} · {c.endpoint} · {c.clientId ? `for ${clientName.get(c.clientId) ?? "one client"}` : "any client"} · added {fmtDate(c.createdAt)}</div>
                  </div>
                  <form action={removeConnection.bind(null, c.id)}><button className="btn btn-sm btn-danger" type="submit">Disconnect and delete keys</button></form>
                </li>
              ))}
            </ul>
          )}
          <form action={addConnection} autoComplete="off" className="grid gap-3 sm:grid-cols-2">
            <Field label="Name"><input className="input" name="name" required maxLength={80} placeholder="Acme HR bucket" /></Field>
            <Field label="Only for this client" hint="Leave on any to allow every client."><select className="input" name="clientId" defaultValue=""><option value="">Any client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Endpoint" hint="https only"><input className="input" name="endpoint" required placeholder="https://s3.ap-south-1.amazonaws.com" /></Field>
            <Field label="Region"><input className="input" name="region" defaultValue="ap-south-1" /></Field>
            <Field label="Bucket"><input className="input" name="bucket" required /></Field>
            <Field label="Folder (optional)"><input className="input" name="prefix" placeholder="resumes/2026/" /></Field>
            <Field label="Access key"><input className="input" name="accessKey" required autoComplete="off" spellCheck={false} /></Field>
            <Field label="Secret key"><input className="input" name="secretKey" type="password" required autoComplete="new-password" spellCheck={false} /></Field>
            <div className="sm:col-span-2"><button className="btn btn-primary" type="submit" disabled={!keyOk}>Check and connect</button>{!keyOk && <span className="faint ml-3 text-xs">Set ENCRYPTION_KEY on the server first.</span>}</div>
          </form>
        </Card>
      </div>
    </>
  );
}
