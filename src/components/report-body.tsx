import { formatRupees } from "@/lib/billing/gst";
import type { ReportData } from "@/lib/reports/rules";
import { Badge } from "@/components/ui";

const day = (iso: string): string => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The report on screen, with the same sections as the PDF. */
export function ReportBody({ data, note }: { data: ReportData; note: string | null }) {
  const c = data.compliance, h = data.hiring, b = data.billing, p = data.people;
  return (
    <div className="grid gap-5 text-sm">
      {note?.trim() && <section><h2 className="h-section mb-1">Summary</h2><p className="whitespace-pre-line">{note}</p></section>}
      {c && (
        <section>
          <h2 className="h-section mb-1">Compliance</h2>
          <p>{c.onTime} on time · {c.late} late · {c.overdue} overdue{c.open ? ` · ${c.open} not due yet` : ""} · on-time rate <strong>{c.ratePct === null ? "not yet known" : `${c.ratePct}%`}</strong></p>
          {c.late_items.length > 0 && <ul className="mt-2 grid gap-1">{c.late_items.slice(0, 12).map((f, i) => <li key={i}>{f.title} <span className="faint">due {day(f.dueOn)}</span> <Badge tone="red">{f.outcome === "overdue" ? `overdue ${f.daysLate}d` : `${f.daysLate}d late`}</Badge></li>)}</ul>}
        </section>
      )}
      {h && (
        <section>
          <h2 className="h-section mb-1">Hiring</h2>
          <p>{h.raised} requisition{h.raised === 1 ? "" : "s"} raised · {h.openNow} open now · {h.submitted} profile{h.submitted === 1 ? "" : "s"} submitted · {h.placed} joined{h.pendingReview ? ` · ${h.pendingReview} waiting for your review` : ""}</p>
          {h.placements.length > 0 && <ul className="mt-2 grid gap-1">{h.placements.map((x, i) => <li key={i}>{x.name} <span className="faint">{x.role} · {day(x.on)}</span></li>)}</ul>}
        </section>
      )}
      {b && (
        <section>
          <h2 className="h-section mb-1">Invoices</h2>
          <p>{b.issuedCount} issued ({formatRupees(b.issuedTotalPaise)}) · received this month {formatRupees(b.paidInMonthPaise)} · outstanding now <strong>{formatRupees(b.outstandingPaise)}</strong>{b.overdueCount ? ` (${formatRupees(b.overduePaise)} overdue)` : ""}</p>
          {b.invoices.length > 0 && <ul className="mt-2 grid gap-1">{b.invoices.map((i, k) => <li key={k}>{i.number} <span className="faint">{formatRupees(i.totalPaise)} · due {day(i.dueOn)} · {i.status.replace("_", " ").toLowerCase()}</span></li>)}</ul>}
        </section>
      )}
      {p && <section><h2 className="h-section mb-1">People</h2><p>{p.headcount} on the books at month end · {p.joiners} joined · {p.leavers} left</p></section>}
      {data.pending.length > 0 && <section><h2 className="h-section mb-1">Needs your attention</h2><ul className="list-disc pl-5">{data.pending.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
      {!c && !h && !b && !p && <p className="dim">Nothing to report for this month.</p>}
    </div>
  );
}
