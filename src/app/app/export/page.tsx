import type { Metadata } from "next";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { isoDate } from "@/lib/hr/dates";
import { EXPORT_HINT, EXPORT_KINDS, EXPORT_LABEL } from "@/lib/search/rules";
import { istToday } from "@/lib/time";
import { Card, ErrorLine, Field, Notice, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Export" };

export default async function ExportPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireStaff();
  const { error } = await searchParams;
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const today = isoDate(istToday(new Date()));
  const dated = new Set(["invoices", "tasks", "time"]);

  return (
    <>
      <PageHeader eyebrow="Data" title="Export to a spreadsheet" />
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="mb-5 max-w-3xl"><Notice>Each export is a CSV file: it opens in Excel, Google Sheets and Numbers. It holds only the clients assigned to you{ctx.role === "ADMIN" ? " (you are an admin, so that is every client)" : ""}, and each download is recorded in the activity log. Pay, ID numbers and bank details are never included.</Notice></div>
      <div className="grid max-w-5xl gap-4 md:grid-cols-2">
        {EXPORT_KINDS.map((k) => (
          <Card key={k}>
            <h2 className="h-section">{EXPORT_LABEL[k]}</h2>
            <p className="dim mb-3 text-sm">{EXPORT_HINT[k]}</p>
            <form action={`/app/export/${k}`} method="get" className="grid gap-3">
              <Field label="Client"><select className="input" name="client" defaultValue=""><option value="">All my clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              {dated.has(k) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="From (optional)"><input className="input" type="date" name="from" max={today} /></Field>
                  <Field label="To (optional)"><input className="input" type="date" name="to" /></Field>
                </div>
              )}
              <div><button className="btn btn-primary btn-sm" type="submit">Download CSV</button></div>
            </form>
          </Card>
        ))}
      </div>
    </>
  );
}
