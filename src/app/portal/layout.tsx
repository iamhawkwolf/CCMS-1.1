import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { BrandMark } from "@/components/brand-mark";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { DemoBanner } from "@/components/demo-banner";
import Link from "next/link";
import { clientVisibleWhere } from "@/lib/vault/service";
import { portalFeatures } from "@/lib/portal/service";
import { signOut } from "../actions-auth";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireClientUser();
  const sharedDocs = await db.vaultDoc.count({ where: { consultancyId: ctx.consultancyId, ...clientVisibleWhere(ctx.clientId) } });
  const sentReports = await db.monthlyReport.count({ where: { consultancyId: ctx.consultancyId, clientId: ctx.clientId, status: "SENT" } });
  const features = await portalFeatures(ctx);
  const pending = features.approvals ? await db.approval.count({ where: { consultancyId: ctx.consultancyId, clientId: ctx.clientId, status: "PENDING" } }) : 0;
  const [client, brand] = await Promise.all([
    db.client.findUniqueOrThrow({ where: { id: ctx.clientId }, select: { name: true } }),
    db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId }, select: { id: true, logoKey: true, logoUpdatedAt: true, brandColor: true } }),
  ]);
  const accent = safeBrandColor(brand.brandColor);
  return (
    <div className="frame">
      {ctx.isDemo && <DemoBanner canReset={false} />}
      <header className="mb-7 flex items-center justify-between gap-3" style={accent ? { borderTop: `4px solid ${accent}`, paddingTop: ".9rem" } : undefined}>
        <div className="flex items-center gap-3">
          <BrandMark src={logoSrc(brand)} name={ctx.consultancyName} size={40} />
          <span className="leading-tight">
            <span className="block font-semibold tracking-tight">{ctx.consultancyName}</span>
            <span className="faint block text-xs">for {client.name}</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Link href="/portal" className="btn btn-sm">Home</Link>
          {features.invoicing && <Link href="/portal/invoices" className="btn btn-sm">Invoices</Link>}
          {features.approvals && <Link href="/portal/approvals" className="btn btn-sm">Approvals{pending > 0 ? ` (${pending})` : ""}</Link>}
          {features.reports && sentReports > 0 && <Link href="/portal/reports" className="btn btn-sm">Reports</Link>}
          {features.uploads && <Link href="/portal/uploads" className="btn btn-sm">Send files</Link>}
          {features.documents && sharedDocs > 0 && <Link href="/portal/documents" className="btn btn-sm">Documents</Link>}
          <Link href="/portal/settings" className="btn btn-sm">Notifications</Link>
          <form action={signOut}><button className="btn btn-sm" type="submit">Sign out</button></form>
        </div>
      </header>
      <div className="mx-auto max-w-5xl">{children}</div>
    </div>
  );
}
