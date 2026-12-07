import Link from "next/link";
import type { Table } from "@/lib/analytics/service";
import { RANGE_KEYS, RANGE_LABEL, SECTIONS, SECTION_LABEL, type Range, type Section } from "@/lib/analytics/rules";

export type ReportsTab = Section | "monthly";

/** The sub-menu on the reports screens. `monthly` is the branded monthly report (T24). */
export function ReportsTabs({ active, query, sections, monthly = false }: { active: ReportsTab; query: string; sections: readonly Section[]; monthly?: boolean }) {
  return (
    <nav className="tabs mb-5" aria-label="Reports">
      {SECTIONS.filter((s) => sections.includes(s)).map((s) => <Link key={s} href={`/app/analytics?tab=${s}${query ? `&${query}` : ""}`} className="tab" aria-current={s === active ? "page" : undefined}>{SECTION_LABEL[s]}</Link>)}
      {monthly && <Link href="/app/reports" className="tab" aria-current={active === "monthly" ? "page" : undefined}>Monthly report</Link>}
    </nav>
  );
}

/** Date range and client, as a plain GET form so the address can be shared or saved. */
export function AnalyticsFilters({ tab, range, clientId, clients }: { tab: Section; range: Range; clientId: string; clients: ReadonlyArray<{ id: string; name: string }> }) {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return (
    <form method="get" className="mb-5 flex flex-wrap items-end gap-3" aria-label="Filter the report">
      <input type="hidden" name="tab" value={tab} />
      <label className="field"><span>Period</span>
        <select className="input" name="range" defaultValue={range.key}>{RANGE_KEYS.map((k) => <option key={k} value={k}>{RANGE_LABEL[k]}</option>)}</select>
      </label>
      <label className="field"><span>From (custom)</span><input className="input" type="date" name="from" defaultValue={range.key === "custom" ? day(range.from) : ""} /></label>
      <label className="field"><span>To (custom)</span><input className="input" type="date" name="to" defaultValue={range.key === "custom" ? day(new Date(range.to.getTime() - 86_400_000)) : ""} /></label>
      <label className="field"><span>Client</span>
        <select className="input" name="client" defaultValue={clientId}><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </label>
      <button className="btn btn-sm" type="submit">Show</button>
      <span className="faint pb-2 text-xs">{range.label}</span>
    </form>
  );
}

const show = (v: string | number | null): string => (v === null ? "-" : typeof v === "number" ? v.toLocaleString("en-IN") : v);

/** The numbers behind a chart, always on the page for screen readers and printing, folded away until asked for. */
export function TableView({ table, open = false }: { table: Table; open?: boolean }) {
  return (
    <details className="mt-3" open={open}>
      <summary className="cursor-pointer text-sm underline">Table view: {table.title}</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="table">
          <thead><tr>{table.header.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
          <tbody>
            {table.rows.length === 0 ? <tr><td colSpan={table.header.length} className="faint">Nothing in this period.</td></tr> : table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{show(c)}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** A horizontal bar for one row of a ranking, with its number beside it. */
export function Bar({ label, value, max, text, tone = "blue" }: { label: string; value: number; max: number; text: string; tone?: "blue" | "green" | "red" }) {
  const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="grid grid-cols-[minmax(6rem,12rem)_1fr_auto] items-center gap-3 text-sm">
      <span className="truncate" title={label}>{label}</span>
      <span className="h-2.5 overflow-hidden rounded-full" style={{ background: "var(--track)" }} aria-hidden><span className="block h-full rounded-full" style={{ width: `${value > 0 ? w : 0}%`, background: `var(--${tone}-mark, var(--blue-mark))` }} /></span>
      <span className="tabular-nums">{text}</span>
    </div>
  );
}
