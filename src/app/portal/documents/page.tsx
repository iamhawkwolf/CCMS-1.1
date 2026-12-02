import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { CATEGORY_LABEL, expiryState } from "@/lib/vault/rules";
import { clientVisibleWhere } from "@/lib/vault/service";
import { istToday } from "@/lib/time";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Shared documents" };

// Documents the consultancy has marked visible for this company. Nothing else in the vault can be reached from here.
export default async function PortalDocuments() {
  const ctx = await requireClientUser();
  if (!(await isFeatureOn("document_vault", ctx.consultancyId, ctx.plan, ctx.clientId)) || !(await isFeatureOn("client_portal", ctx.consultancyId, ctx.plan, ctx.clientId))) return <Empty title="Not available" hint="Documents are not shared with you right now." />;
  const docs = await db.vaultDoc.findMany({ where: { consultancyId: ctx.consultancyId, ...clientVisibleWhere(ctx.clientId) }, orderBy: { updatedAt: "desc" }, take: 200, select: { id: true, title: true, category: true, expiresOn: true, updatedAt: true } });
  const today = istToday(new Date());
  return (
    <>
      <PageHeader eyebrow="Documents" title="Shared documents" back="/portal" />
      {docs.length === 0 ? <Empty title="Nothing shared yet" hint="Your consultant can share contracts, policies and statutory papers here." /> : (
        <Card>
          <table className="table">
            <thead><tr><th>Document</th><th>Category</th><th>Expires</th><th>Updated</th></tr></thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td><Link href={`/api/vault/${d.id}`} target="_blank" className="font-semibold">{d.title}</Link></td>
                  <td>{CATEGORY_LABEL[d.category]}</td>
                  <td>{d.expiresOn ? <>{fmtDate(d.expiresOn)} {expiryState(d.expiresOn, today) === "expired" && <Badge tone="red">Expired</Badge>}</> : "-"}</td>
                  <td>{fmtDate(d.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
