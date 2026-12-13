import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { MAX_FILE_BYTES, UPLOAD_CATEGORIES } from "@/lib/portal/rules";
import { myUploads, portalFeatures } from "@/lib/portal/service";
import { ActionForm } from "@/components/action-form";
import { SizedFileInput } from "@/components/sized-file-input";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";
import { uploadAction } from "../portal-actions";

export const metadata: Metadata = { title: "Send files" };

const kb = (n: number): string => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function PortalUploads() {
  const ctx = await requireClientUser();
  const f = await portalFeatures(ctx);
  if (!f.uploads) return <Empty title="Not available" hint={`Sending files is not switched on for your account. Please contact ${ctx.consultancyName}.`} />;
  const rows = await myUploads(db, ctx);
  return (
    <>
      <PageHeader eyebrow="Send files" title={`Send a file to ${ctx.consultancyName}`} back="/portal" />
      <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <Card className="content-start">
          <h2 className="h-section mb-1">New file</h2>
          <p className="dim mb-3 text-sm">For example an attendance sheet or joining forms. Your consultant is told as soon as it arrives. PDF, JPG, PNG, Word, Excel or CSV, up to {Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB.</p>
          <ActionForm action={uploadAction} submit="Send file" encType="multipart/form-data" resetOnOk>
            <Field label="What is it?"><select className="input" name="category" defaultValue="ATTENDANCE">{Object.entries(UPLOAD_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Short title" hint="For example: Attendance sheet, November"><input className="input" name="title" required minLength={2} maxLength={120} /></Field>
            <Field label="Note (optional)"><textarea className="input" name="note" rows={2} maxLength={500} /></Field>
            <Field label="File"><SizedFileInput maxBytes={MAX_FILE_BYTES} className="input" name="file" required accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.csv" /></Field>
          </ActionForm>
        </Card>
        <Card className="overflow-x-auto">
          <h2 className="h-section mb-3">Sent so far</h2>
          {rows.length === 0 ? <Empty title="Nothing sent yet" hint="Files you send appear here." /> : (
            <table className="table">
              <thead><tr><th>File</th><th>Type</th><th>Sent</th><th>Seen</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td><a className="font-semibold hover:underline" href={`/api/portal/uploads/${r.id}`}>{r.title}</a><div className="faint text-xs">{r.fileName} · {kb(r.size)}{r.note ? ` · ${r.note}` : ""}</div></td>
                  <td>{UPLOAD_CATEGORIES[r.category as keyof typeof UPLOAD_CATEGORIES] ?? r.category}</td>
                  <td className="whitespace-nowrap">{fmtDate(r.createdAt)}</td>
                  <td>{r.seenAt ? <Badge tone="green">Seen</Badge> : <Badge tone="dim">Not yet</Badge>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
