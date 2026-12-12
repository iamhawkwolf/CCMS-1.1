import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { UPLOAD_CATEGORIES } from "@/lib/portal/rules";
import { staffUploads } from "@/lib/portal/service";
import { ModuleOff } from "@/components/people-tabs";
import { PortalTabs } from "@/components/portal-tabs";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";
import { seenAction } from "../actions";

export const metadata: Metadata = { title: "Files from clients" };

const kb = (n: number): string => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function StaffUploadsPage() {
  const ctx = await requireStaff();
  if (!(await isFeatureOn("client_portal", ctx.consultancyId, ctx.plan))) return <ModuleOff name="Client portal" />;
  const [rows, unseen] = await Promise.all([
    staffUploads(db, ctx),
    db.clientUpload.count({ where: { consultancyId: ctx.consultancyId, seenAt: null, client: clientScope(ctx) } }),
  ]);
  return (
    <>
      <PageHeader eyebrow="Client portal" title="Files from clients" />
      <PortalTabs active="uploads" unseen={unseen} />
      <Card className="overflow-x-auto">
        {rows.length === 0 ? <Empty title="No files yet" hint="When a client sends an attendance sheet or joining forms from their portal, it appears here." /> : (
          <table className="table">
            <thead><tr><th>File</th><th>Client</th><th>Type</th><th>Sent</th><th /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td><a className="font-semibold hover:underline" href={`/api/portal/uploads/${r.id}`}>{r.title}</a><div className="faint text-xs">{r.fileName} · {kb(r.size)}{r.note ? ` · ${r.note}` : ""}</div></td>
                <td><Link className="hover:underline" href={`/app/clients/${r.client.id}`}>{r.client.name}</Link></td>
                <td>{UPLOAD_CATEGORIES[r.category as keyof typeof UPLOAD_CATEGORIES] ?? r.category}</td>
                <td className="whitespace-nowrap">{fmtDate(r.createdAt)}</td>
                <td>{r.seenAt ? <Badge tone="green">Seen</Badge> : <form action={seenAction.bind(null, r.id)}><button className="btn btn-sm" type="submit">Mark as seen</button></form>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </>
  );
}
