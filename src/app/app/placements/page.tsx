import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { requisitionClientIds } from "@/lib/services/requisition-admin";
import { loadPlacements, toRevenueRows } from "@/lib/services/placement";
import { summarizeRevenue } from "@/lib/billing/placement";
import { formatRupees } from "@/lib/billing/gst";
import { daysUntil } from "@/lib/time";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Placements" };

// T12.4 and T12.5: every candidate who joined, with the fee, where its invoice stands and when the guarantee ends, and revenue per client.
export default async function Placements() {
  const ctx = await requireStaff();
  const ids = await requisitionClientIds(ctx);
  const rows = await loadPlacements(ctx, ids);
  const revenue = summarizeRevenue(toRevenueRows(rows));
  const now = new Date();

  return (
    <>
      <PageHeader eyebrow="Billing" title="Placements" />
      {rows.length === 0 ? <Empty title="No placements yet" hint="When you mark an accepted candidate as joined, they appear here with their fee invoice." /> : (
        <>
          <Card className="mb-5">
            <h2 className="h-section mb-3">Placement revenue</h2>
            <div className="mb-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <div><div className="faint text-xs">Billed (with GST)</div><div className="num text-xl">{formatRupees(revenue.total.billedPaise)}</div></div>
              <div><div className="faint text-xs">Received</div><div className="num text-xl">{formatRupees(revenue.total.paidPaise)}</div></div>
              <div><div className="faint text-xs">Credited back</div><div className="num text-xl">{formatRupees(revenue.total.creditedPaise)}</div></div>
              <div><div className="faint text-xs">Net billed</div><div className="num text-xl">{formatRupees(revenue.total.netPaise)}</div></div>
            </div>
            <table className="table">
              <thead><tr><th>Client</th><th>Placements</th><th>Billed</th><th>Received</th><th>Credited</th><th>Net</th></tr></thead>
              <tbody>{revenue.perClient.map((c) => <tr key={c.clientId}><td>{c.clientName}</td><td>{c.placements}</td><td>{formatRupees(c.billedPaise)}</td><td>{formatRupees(c.paidPaise)}</td><td>{formatRupees(c.creditedPaise)}</td><td>{formatRupees(c.netPaise)}</td></tr>)}</tbody>
            </table>
          </Card>

          <Card className="overflow-x-auto !p-2">
            <table className="table">
              <thead><tr><th>Candidate</th><th>Role and client</th><th>Joined</th><th>Fee</th><th>Invoice</th><th>Guarantee</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const left = r.guaranteeEndsOn ? daysUntil(r.guaranteeEndsOn, now) : null;
                  return (
                    <tr key={r.offerId}>
                      <td className="font-semibold">{r.candidate}</td>
                      <td><Link href={`/app/requisitions/${r.requisitionId}`} className="hover:underline">{r.role}</Link><div className="faint text-xs">{r.clientName}</div></td>
                      <td className="text-sm">{fmtDate(r.joinedOn)}<div className="faint text-xs">CTC ₹{r.ctc.toLocaleString("en-IN")}</div></td>
                      <td className="text-sm">{r.feePaise ? formatRupees(r.feePaise) : <span className="faint">No fee set</span>}</td>
                      <td className="text-sm">
                        {r.invoice ? <><Link href={`/app/invoices/${r.invoice.id}`} className="hover:underline">{r.invoice.number}</Link> <Badge tone={r.invoice.status === "PAID" ? "green" : r.invoice.status === "DRAFT" ? "dim" : "blue"}>{r.invoice.status.replace("_", " ").toLowerCase()}</Badge>{r.invoice.creditedPaise > 0 && <div className="faint text-xs">Credited {formatRupees(r.invoice.creditedPaise)}</div>}</> : <Link href={`/app/requisitions/${r.requisitionId}`} className="faint hover:underline">Make the invoice</Link>}
                      </td>
                      <td className="text-sm">
                        {r.left ? <><Badge tone="red">Left {fmtDate(r.left)}</Badge>{r.replacementRequisitionId && <div><Link className="link text-xs" href={`/app/requisitions/${r.replacementRequisitionId}`}>Replacement</Link></div>}</> : r.guaranteeEndsOn ? <>{fmtDate(r.guaranteeEndsOn)}<div className="faint text-xs">{left !== null && left >= 0 ? `${left} day${left === 1 ? "" : "s"} left` : "Over"}</div></> : <span className="faint">-</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </>
  );
}
