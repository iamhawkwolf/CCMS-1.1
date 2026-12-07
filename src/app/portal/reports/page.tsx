import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { monthLabel } from "@/lib/reports/rules";
import { portalReports } from "@/lib/reports/service";
import { Card, Empty, PageHeader, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Monthly reports" };

// The monthly reports the consultancy has sent for this company, newest first. Drafts are never listed.
export default async function PortalReports() {
  const ctx = await requireClientUser();
  const on = (k: Parameters<typeof isFeatureOn>[0]) => isFeatureOn(k, ctx.consultancyId, ctx.plan, ctx.clientId);
  if (!(await on("client_portal")) || !(await on("analytics"))) return <Empty title="Not available" hint="Reports are not shared with you right now." />;
  const rows = await portalReports(db, ctx.consultancyId, ctx.clientId);
  return (
    <>
      <PageHeader eyebrow="Reports" title="Monthly reports" back="/portal" />
      {rows.length === 0 ? <Empty title="No reports yet" hint={`${ctx.consultancyName} sends a report here each month.`} /> : (
        <Card>
          <table className="table">
            <thead><tr><th>Month</th><th>Sent</th><th /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/r/${r.shareToken}`} className="font-semibold hover:underline">{monthLabel(r.period)}</Link>{r.summaryNote && <div className="faint text-xs">{r.summaryNote.slice(0, 120)}</div>}</td>
                <td>{r.sentAt ? fmtDate(r.sentAt) : "-"}</td>
                <td><a className="underline text-sm" href={`/r/${r.shareToken}/pdf`} target="_blank" rel="noreferrer">Download PDF</a></td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
      )}
    </>
  );
}
