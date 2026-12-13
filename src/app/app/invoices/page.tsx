import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { formatRupees } from "@/lib/billing/gst";
import { balanceOf } from "@/lib/invoicing/rules";
import { invoiceWhere, settlementOf } from "@/lib/invoicing/service";
import { InvoicesTabs } from "@/components/invoices-tabs";
import { SavedFilters } from "@/components/saved-filters";
import { Badge, ButtonLink, Card, DueBadge, Empty, ErrorLine, Notice, PageHeader, Stat, fmtDate, type Tone } from "@/components/ui";
import { bulkSendAction } from "./billing-actions";

export const metadata: Metadata = { title: "Invoices" };

const tone: Record<string, Tone> = { DRAFT: "dim", SENT: "blue", PARTIALLY_PAID: "blue", PAID: "green", VOID: "dim" };
const STATUSES = ["DRAFT", "SENT", "PARTIALLY_PAID", "PAID", "VOID"] as const;
const LABEL: Record<(typeof STATUSES)[number], string> = { DRAFT: "Drafts", SENT: "Sent", PARTIALLY_PAID: "Partly paid", PAID: "Paid", VOID: "Cancelled" };

type Sp = { status?: string; client?: string; due?: string; notice?: string; error?: string };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const ctx = await requireStaff();
  const sp = await searchParams;
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const extra: Prisma.InvoiceWhereInput = {};
  const status = STATUSES.find((s) => s === sp.status);
  if (status) extra.status = status;
  if (sp.client && clients.some((c) => c.id === sp.client)) extra.clientId = sp.client;
  if (sp.due === "overdue") { extra.status = { in: ["SENT", "PARTIALLY_PAID"] }; extra.dueDate = { lt: new Date() }; }

  const invoices = await db.invoice.findMany({ where: invoiceWhere(ctx, extra), orderBy: { issueDate: "desc" }, take: 200, include: { client: { select: { name: true } }, payments: { select: { amountPaise: true } }, creditNotes: { select: { totalPaise: true } } } });
  const balance = (i: (typeof invoices)[number]) => balanceOf(settlementOf(i));
  const open = invoices.filter((i) => i.status === "SENT" || i.status === "PARTIALLY_PAID");
  const overdue = open.filter((i) => i.dueDate < new Date());
  const drafts = invoices.filter((i) => i.status === "DRAFT");
  const filtered = !!(status || extra.clientId || sp.due);
  const back = `/app/invoices${new URLSearchParams(Object.entries({ status: sp.status, client: sp.client, due: sp.due }).filter((e): e is [string, string] => !!e[1])).toString().replace(/^(.)/, "?$1")}`;

  return (
    <>
      <PageHeader eyebrow="Billing" title="Invoices">
        <Link className="btn btn-sm" href="/app/export">Export</Link>
        <ButtonLink href="/app/invoices/new" primary>New invoice</ButtonLink>
      </PageHeader>
      <InvoicesTabs active="list" />
      {sp.error && <ErrorLine>{sp.error}</ErrorLine>}
      {sp.notice && <div className="mb-4 max-w-3xl"><Notice tone="green"><span className="whitespace-pre-line">{sp.notice}</span></Notice></div>}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Outstanding" value={formatRupees(open.reduce((a, i) => a + balance(i), 0))} tone="blue" />
        <Stat label="Overdue" value={formatRupees(overdue.reduce((a, i) => a + balance(i), 0))} tone={overdue.length ? "red" : "green"} hint={`${overdue.length} invoice${overdue.length === 1 ? "" : "s"}`} />
        <Stat label="Collected" value={formatRupees(invoices.reduce((a, i) => a + i.payments.reduce((b, p) => b + p.amountPaise, 0), 0))} tone="green" />
      </div>

      <SavedFilters ctx={ctx} scope="INVOICES" current={{ status: sp.status, client: sp.client, due: sp.due }} />
      <form method="get" className="mb-5 flex flex-wrap items-end gap-3" aria-label="Filter invoices">
        <label className="field"><span>Status</span>
          <select className="input" name="status" defaultValue={sp.status ?? ""}><option value="">All</option>{STATUSES.map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</select>
        </label>
        <label className="field"><span>Client</span>
          <select className="input" name="client" defaultValue={sp.client ?? ""}><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </label>
        <label className="field"><span>Due</span>
          <select className="input" name="due" defaultValue={sp.due ?? ""}><option value="">Any time</option><option value="overdue">Overdue</option></select>
        </label>
        <button className="btn btn-sm" type="submit">Filter</button>
        {filtered && <Link className="underline text-sm" href="/app/invoices">Clear</Link>}
      </form>

      {invoices.length === 0 ? (
        <Empty
          title={filtered ? "No invoice matches" : "No invoices yet"}
          hint={filtered ? "Try clearing a filter." : "Set up a fee plan so retainers are drafted for you each month, or create a GST invoice by hand for a fixed fee, hourly or per-head work."}
          action={filtered ? <ButtonLink href="/app/invoices">Clear filters</ButtonLink> : <span className="flex gap-2"><ButtonLink href="/app/invoices/new" primary>New invoice</ButtonLink><ButtonLink href="/app/invoices/plans">Fee plans</ButtonLink></span>}
        />
      ) : (
        <>
          <Card className="overflow-x-auto !p-2">
            <table className="table">
              <thead><tr>{drafts.length > 0 && <th aria-label="Select" />}<th>Number</th><th>Client</th><th>Issued</th><th>Due</th><th>Total</th><th>Status</th></tr></thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id}>
                    {drafts.length > 0 && <td>{i.status === "DRAFT" && <input type="checkbox" name="id" value={i.id} form="bulk-send" aria-label={`Select ${i.number}`} />}</td>}
                    <td><Link href={`/app/invoices/${i.id}`} className="font-semibold hover:underline">{i.number}</Link></td>
                    <td>{i.client.name}</td>
                    <td>{fmtDate(i.issueDate)}</td>
                    <td><div>{fmtDate(i.dueDate)}</div>{(i.status === "SENT" || i.status === "PARTIALLY_PAID") && <DueBadge due={i.dueDate} />}</td>
                    <td>{formatRupees(i.totalPaise)}</td>
                    <td><Badge tone={tone[i.status] ?? "dim"}>{i.status.charAt(0) + i.status.slice(1).replace("_", " ").toLowerCase()}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          {drafts.length > 0 && (
            <form id="bulk-send" action={bulkSendAction} className="mt-4 flex flex-wrap items-center gap-3 text-sm">
              <input type="hidden" name="back" value={back} />
              <label className="flex items-center gap-1"><input type="checkbox" name="email" defaultChecked /> Email</label>
              <label className="flex items-center gap-1"><input type="checkbox" name="whatsapp" defaultChecked /> WhatsApp</label>
              <button className="btn btn-sm btn-primary" type="submit">Send the ticked drafts</button>
              <span className="faint text-xs">Each draft is sent on its own: one with no lines or whose client has invoicing switched off is left and reported.</span>
            </form>
          )}
          {invoices.length === 200 && <p className="faint mt-3 text-xs">Showing the latest 200. Use the filters to narrow it down, or export the lot.</p>}
        </>
      )}
    </>
  );
}
