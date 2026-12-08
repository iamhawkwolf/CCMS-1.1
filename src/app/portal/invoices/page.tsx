import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { formatRupees } from "@/lib/billing/gst";
import { portalFeatures, portalInvoices } from "@/lib/portal/service";
import { Badge, Card, Empty, PageHeader, Stat, fmtDate, type Tone } from "@/components/ui";

export const metadata: Metadata = { title: "Invoices" };

const TONE: Record<string, Tone> = { paid: "green", overdue: "red", due_soon: "blue", upcoming: "dim" };
const WORD: Record<string, string> = { paid: "paid", overdue: "overdue", due_soon: "due soon", upcoming: "not yet due" };

// Sent invoices for this company only: what is owed, how to pay, and the PDF. Drafts are never shown.
export default async function PortalInvoices() {
  const ctx = await requireClientUser();
  const f = await portalFeatures(ctx);
  if (!f.invoicing) return <Empty title="Not available" hint={`Invoices are not shown in your portal right now. Please contact ${ctx.consultancyName}.`} />;
  const rows = await portalInvoices(db, ctx);
  const owed = rows.filter((r) => r.status !== "VOID").reduce((n, r) => n + r.balancePaise, 0);
  const overdue = rows.filter((r) => r.state === "overdue").reduce((n, r) => n + r.balancePaise, 0);
  return (
    <>
      <PageHeader eyebrow="Billing" title="Invoices" back="/portal" />
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <Stat label="To pay" value={formatRupees(owed)} tone="blue" />
        <Stat label="Overdue" value={formatRupees(overdue)} tone={overdue ? "red" : "green"} />
      </div>
      {rows.length === 0 ? <Empty title="No invoices yet" hint={`${ctx.consultancyName} sends invoices here.`} /> : (
        <Card className="overflow-x-auto !p-2">
          <table className="table">
            <thead><tr><th>Invoice</th><th>Issued</th><th>Due</th><th>Total</th><th>To pay</th><th>Status</th><th /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td className="font-semibold">{r.number}</td>
                <td>{fmtDate(r.issueDate)}</td>
                <td>{fmtDate(r.dueDate)}</td>
                <td>{formatRupees(r.totalPaise)}</td>
                <td>{r.status === "VOID" ? "-" : formatRupees(r.balancePaise)}</td>
                <td>{r.status === "VOID" ? <Badge tone="dim">cancelled</Badge> : <Badge tone={TONE[r.state] ?? "dim"}>{WORD[r.state]}</Badge>}</td>
                <td className="whitespace-nowrap text-sm">
                  {r.shareToken && <a className="underline" href={`/inv/${r.shareToken}`} target="_blank" rel="noreferrer">Open</a>}
                  {r.payLink && <> · <a className="underline" href={r.payLink} rel="noreferrer">Pay online</a></>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
      )}
    </>
  );
}
