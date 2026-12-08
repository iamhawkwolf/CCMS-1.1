import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { formatRupees } from "@/lib/billing/gst";
import { AGEING_BUCKETS, AGEING_LABEL, ageingReport } from "@/lib/invoicing/rules";
import { outstanding } from "@/lib/invoicing/service";
import { InvoicesTabs } from "@/components/invoices-tabs";
import { Card, Empty, PageHeader, Stat } from "@/components/ui";

export const metadata: Metadata = { title: "Ageing" };

const money = (p: number) => (p ? formatRupees(p) : "");

export default async function AgeingPage() {
  const ctx = await requireStaff();
  const rows = await outstanding(db, ctx);
  const rep = ageingReport(rows, new Date());
  const overdue = rep.totals.D0_30 + rep.totals.D31_60 + rep.totals.D60_PLUS;

  return (
    <>
      <PageHeader eyebrow="Billing" title="Ageing of unpaid invoices" />
      <InvoicesTabs active="ageing" />
      <div className="mb-5 grid max-w-4xl gap-3 sm:grid-cols-4">
        <Stat label="Owed in all" value={formatRupees(rep.total)} />
        <Stat label="Not yet due" value={formatRupees(rep.totals.CURRENT)} tone="green" />
        <Stat label="Overdue" value={formatRupees(overdue)} tone={overdue ? "red" : "green"} />
        <Stat label="Over 60 days" value={formatRupees(rep.totals.D60_PLUS)} tone={rep.totals.D60_PLUS ? "red" : "green"} />
      </div>
      {rep.rows.length === 0 ? <Empty title="Nothing is owed" hint="Sent invoices that are still unpaid appear here by how long they are overdue." /> : (
        <Card className="max-w-4xl overflow-x-auto !p-2">
          <table className="table">
            <thead><tr><th>Client</th>{AGEING_BUCKETS.map((b) => <th key={b}>{AGEING_LABEL[b]}</th>)}<th>Total</th></tr></thead>
            <tbody>
              {rep.rows.map((r) => (
                <tr key={r.clientId}>
                  <td><Link className="font-semibold hover:underline" href={`/app/clients/${r.clientId}`}>{r.client}</Link><div className="faint text-xs">{r.invoices} invoice{r.invoices === 1 ? "" : "s"}</div></td>
                  {AGEING_BUCKETS.map((b) => <td key={b}>{money(r.buckets[b])}</td>)}
                  <td><strong>{formatRupees(r.total)}</strong></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td><strong>Total</strong></td>{AGEING_BUCKETS.map((b) => <td key={b}><strong>{money(rep.totals[b])}</strong></td>)}<td><strong>{formatRupees(rep.total)}</strong></td></tr></tfoot>
          </table>
        </Card>
      )}
      <p className="faint mt-3 max-w-4xl text-xs">Days are counted from the invoice&apos;s due date. What is owed is the total less payments, credit notes and TDS the client deducted. Drafts and cancelled invoices are left out.</p>
      {rows.length > 0 && (
        <Card className="mt-5 max-w-4xl">
          <h2 className="h-section mb-3">Unpaid invoices</h2>
          <ul className="grid gap-1.5 text-sm">
            {[...rows].sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime()).map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2"><span><Link className="hover:underline" href={`/app/invoices/${r.id}`}>{r.number}</Link> <span className="dim">· {r.clientName}</span></span><span>{formatRupees(r.balancePaise)}</span></li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
