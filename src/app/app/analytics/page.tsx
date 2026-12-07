import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { formatRupees } from "@/lib/billing/gst";
import { businessReport, complianceReport, hiringReport, hrReport, type Filters } from "@/lib/analytics/service";
import { sectionsOn } from "@/lib/analytics/load";
import { SECTION_LABEL, WEEKDAYS, hoursOf, isSection, pctText, rangeQuery, resolveRange, REQ_AGE_BUCKETS, REQ_AGE_LABEL, type Section } from "@/lib/analytics/rules";
import { AnalyticsFilters, Bar, ReportsTabs, TableView } from "@/components/analytics-ui";
import { ModuleOff } from "@/components/people-tabs";
import { BarChart, LineChart } from "@/components/charts";
import { Card, Empty, PageHeader, Stat } from "@/components/ui";

export const metadata: Metadata = { title: "Reports" };

type Sp = { tab?: string; range?: string; from?: string; to?: string; client?: string };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const ctx = await requireStaff();
  if (!(await isFeatureOn("analytics", ctx.consultancyId, ctx.plan))) return <ModuleOff name="Reports and analytics" />;
  const sp = await searchParams;
  const sections = await sectionsOn(ctx);
  if (sections.length === 0) return <Empty title="Nothing to report on yet" hint="Switch on hiring, billing, compliance or staff profiles to see their numbers here." />;
  const tab: Section = sp.tab && isSection(sp.tab) && sections.includes(sp.tab) ? sp.tab : sections[0]!;

  const now = new Date();
  const range = resolveRange(sp.range, sp.from, sp.to, now);
  const clients = await db.client.findMany({ where: clientScope(ctx), select: { id: true, name: true }, orderBy: { name: "asc" } });
  const clientId = clients.some((c) => c.id === sp.client) ? sp.client! : "";
  const f: Filters = { range, clientId: clientId || null };
  const query = `${rangeQuery(range)}${clientId ? `&client=${clientId}` : ""}`;
  const monthlyOn = false; // switched on with T24

  return (
    <>
      <PageHeader eyebrow="Reports" title={SECTION_LABEL[tab]}>
        <Link className="btn btn-sm" href={`/app/analytics/export/${tab}?${query}`}>Download as Excel (CSV)</Link>
      </PageHeader>
      <ReportsTabs active={tab} query={query} sections={sections} monthly={monthlyOn} />
      <AnalyticsFilters tab={tab} range={range} clientId={clientId} clients={clients} />
      {clients.length === 0 ? <Empty title="No clients yet" hint="Reports appear once you have clients." action={ctx.role === "ADMIN" ? <Link className="btn btn-primary" href="/app/clients/new">Add client</Link> : undefined} /> : (
        tab === "hiring" ? <Hiring ctx={ctx} f={f} /> : tab === "business" ? <Business ctx={ctx} f={f} /> : tab === "compliance" ? <Compliance ctx={ctx} f={f} /> : <Hr ctx={ctx} f={f} />
      )}
    </>
  );
}

type Ctx = Awaited<ReturnType<typeof requireStaff>>;

async function Hiring({ ctx, f }: { ctx: Ctx; f: Filters }) {
  const h = await hiringReport(db, ctx, f);
  const t = (id: string) => h.tables.find((x) => x.id === id)!;
  const max = Math.max(1, ...h.funnel.rows.map((r) => r.count));
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Open requisitions" value={h.openReqs} tone="blue" hint="Right now" />
        <Stat label="Profiles waiting for the client" value={h.pendingReview} tone={h.pendingReview ? "blue" : "green"} hint="Right now" />
        <Stat label="Average days to fill" value={h.fill.average ?? "-"} tone="blue" hint={h.fill.filled ? `${h.fill.filled} filled · median ${h.fill.median} · ${h.fill.fastest} to ${h.fill.slowest} days` : "No requisition raised in this period has been filled yet"} />
        <Stat label="Joined of submitted" value={pctText(h.funnel.rows[4]!.overallPct)} tone="green" hint={`${h.funnel.rows[4]!.count} of ${h.funnel.total} profiles`} />
      </div>
      <Card>
        <h2 className="h-section mb-1">Hiring funnel</h2>
        <p className="dim mb-3 text-sm">Profiles submitted for requisitions raised in this period, and how far each got. Each step counts everyone who got that far, so the numbers only fall.</p>
        <div className="grid gap-2">
          {h.funnel.rows.map((r) => <Bar key={r.stage} label={r.label} value={r.count} max={max} text={`${r.count}${r.stepPct !== null ? ` · ${r.stepPct}% of previous` : ""}`} tone={r.stage === "JOINED" ? "green" : "blue"} />)}
          <Bar label="Rejected" value={h.funnel.rejected} max={max} text={`${h.funnel.rejected}`} tone="red" />
        </div>
        <TableView table={t("funnel")} />
      </Card>
      <Card className="overflow-x-auto">
        <h2 className="h-section mb-1">Per client</h2>
        <p className="dim mb-3 text-sm">Open requisitions, profiles waiting for review, time to fill and how old the oldest open requisition is.</p>
        <table className="table">
          <thead><tr><th>Client</th><th>Open</th><th>To review</th><th>Filled</th><th>Avg days to fill</th><th>Oldest open (days)</th><th>Submitted</th><th>Joined</th></tr></thead>
          <tbody>{h.perClient.map((c) => <tr key={c.clientId}><td><Link className="font-semibold hover:underline" href={`/app/clients/${c.clientId}`}>{c.client}</Link></td><td>{c.openReqs}</td><td>{c.pendingReview}</td><td>{c.filled}</td><td>{c.avgDaysToFill ?? "-"}</td><td>{c.oldestOpenDays ?? "-"}</td><td>{c.submitted}</td><td>{c.joined}</td></tr>)}</tbody>
        </table>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="h-section mb-3">Open requisitions by age</h2>
          <BarChart points={REQ_AGE_BUCKETS.map((b) => ({ label: REQ_AGE_LABEL[b].replace(" days", ""), value: h.ageing[b], detail: REQ_AGE_LABEL[b] }))} unit="requisitions" ariaLabel="Open requisitions by age" />
          <TableView table={t("ageing")} />
        </Card>
        <Card className="overflow-x-auto">
          <h2 className="h-section mb-3">Funnel per requisition</h2>
          {h.perRequisition.length === 0 ? <p className="dim text-sm">No requisition was raised in this period.</p> : (
            <table className="table">
              <thead><tr><th>Requisition</th><th>Sub.</th><th>Short.</th><th>Int.</th><th>Off.</th><th>Joined</th></tr></thead>
              <tbody>{h.perRequisition.slice(0, 15).map((r) => <tr key={r.id}><td><Link className="hover:underline" href={`/app/requisitions/${r.id}`}>{r.title}</Link><div className="faint text-xs">{r.client}</div></td>{r.funnel.rows.map((x) => <td key={x.stage}>{x.count}</td>)}</tr>)}</tbody>
            </table>
          )}
          <TableView table={t("requisition")} />
        </Card>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="overflow-x-auto">
          <h2 className="h-section mb-1">By who submitted the profile</h2>
          <p className="dim mb-3 text-sm">Who submitted the profile, taken from the first entry in its history.</p>
          <PersonTable rows={h.byRecruiter} />
          <TableView table={t("recruiter")} />
        </Card>
        <Card className="overflow-x-auto">
          <h2 className="h-section mb-1">By where the requisition came from</h2>
          <p className="dim mb-3 text-sm">Raised by the client in the portal, or by your team. A candidate source (job board, referral) is not recorded on a profile yet.</p>
          <PersonTable rows={h.bySource} />
          <TableView table={t("source")} />
        </Card>
      </div>
      <TableView table={t("client")} />
    </div>
  );
}

function PersonTable({ rows }: { rows: Awaited<ReturnType<typeof hiringReport>>["byRecruiter"] }) {
  if (rows.length === 0) return <p className="dim text-sm">No profiles in this period.</p>;
  return (
    <table className="table">
      <thead><tr><th>Name</th><th>Submitted</th><th>Interview</th><th>Offered</th><th>Joined</th><th>Joined %</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key}><td>{r.label}</td><td>{r.submitted}</td><td>{r.interviewed}</td><td>{r.offered}</td><td>{r.placed}</td><td>{pctText(r.placedPct)}</td></tr>)}</tbody>
    </table>
  );
}

async function Business({ ctx, f }: { ctx: Ctx; f: Filters }) {
  const timeOn = await isFeatureOn("time_tracking", ctx.consultancyId, ctx.plan);
  const b = await businessReport(db, ctx, f, new Date(), { time: timeOn });
  const t = (id: string) => b.tables.find((x) => x.id === id)!;
  const maxRev = Math.max(1, ...b.money.map((m) => m.invoicedPaise));
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Invoiced (before GST)" value={formatRupees(b.totals.invoicedPaise)} tone="blue" />
        <Stat label="Collected" value={formatRupees(b.totals.collectedPaise)} tone="green" />
        <Stat label="Receivable now" value={formatRupees(b.totals.outstandingPaise)} tone="blue" />
        <Stat label="Overdue now" value={formatRupees(b.totals.overduePaise)} tone={b.totals.overduePaise ? "red" : "green"} />
      </div>
      <Card>
        <h2 className="h-section mb-3">Revenue per client</h2>
        {b.money.every((m) => m.invoicedPaise === 0) ? <p className="dim text-sm">Nothing was invoiced in this period.</p> : (
          <div className="grid gap-2">{b.money.filter((m) => m.invoicedPaise > 0).map((m) => <Bar key={m.clientId} label={m.client} value={m.invoicedPaise} max={maxRev} text={formatRupees(m.invoicedPaise)} />)}</div>
        )}
        <TableView table={t("revenue")} />
      </Card>
      <Card>
        <h2 className="h-section mb-3">Invoiced and collected by month</h2>
        <BarChart points={b.months.map((m) => ({ label: m.label, value: Math.round(m.invoicedPaise / 100), detail: `${m.label}: invoiced ${formatRupees(m.invoicedPaise)}, collected ${formatRupees(m.collectedPaise)}` }))} unit="₹ invoiced" ariaLabel="Invoiced by month" />
        <TableView table={t("months")} />
      </Card>
      <Card className="overflow-x-auto">
        <h2 className="h-section mb-1">Receivables by age</h2>
        <p className="dim mb-3 text-sm">What is owed now, by how long past the due date. Net of payments, credit notes and TDS.</p>
        {b.receivables.rows.length === 0 ? <p className="dim text-sm">Nothing is owed.</p> : (
          <table className="table">
            <thead><tr><th>Client</th><th>Not yet due</th><th>0 to 30</th><th>31 to 60</th><th>Over 60</th><th>Total</th></tr></thead>
            <tbody>{b.receivables.rows.map((r) => <tr key={r.clientId}><td>{r.client}</td><td>{formatRupees(r.buckets.CURRENT)}</td><td>{formatRupees(r.buckets.D0_30)}</td><td>{formatRupees(r.buckets.D31_60)}</td><td>{formatRupees(r.buckets.D60_PLUS)}</td><td className="font-semibold">{formatRupees(r.total)}</td></tr>)}</tbody>
          </table>
        )}
        <TableView table={t("ageing")} />
      </Card>
      {timeOn && (
        <Card className="overflow-x-auto">
          <h2 className="h-section mb-1">Revenue against tracked hours</h2>
          <p className="dim mb-3 text-sm">What each client brought in for the hours your team tracked on them. A low figure means a lot of effort for the fee. Costs are not tracked, so this is revenue, not profit.</p>
          <table className="table">
            <thead><tr><th>Client</th><th>Invoiced</th><th>Hours tracked</th><th>Billable</th><th>Per tracked hour</th></tr></thead>
            <tbody>{b.profit.map((p) => <tr key={p.clientId}><td>{p.client}</td><td>{formatRupees(p.revenuePaise)}</td><td>{hoursOf(p.minutes)}</td><td>{hoursOf(p.billableMinutes)}</td><td>{p.perHourPaise === null ? "-" : formatRupees(p.perHourPaise)}</td></tr>)}</tbody>
          </table>
          <TableView table={t("profit")} />
        </Card>
      )}
    </div>
  );
}

async function Compliance({ ctx, f }: { ctx: Ctx; f: Filters }) {
  const c = await complianceReport(db, ctx, f);
  const t = (id: string) => c.tables.find((x) => x.id === id)!;
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Filed on time" value={c.overall.onTime} tone="green" />
        <Stat label="Filed late" value={c.overall.late} tone={c.overall.late ? "red" : "green"} />
        <Stat label="Overdue, not filed" value={c.overall.overdue} tone={c.overall.overdue ? "red" : "green"} />
        <Stat label="On-time rate" value={pctText(c.overall.rate)} tone="blue" hint="Of filings already due" />
      </div>
      <Card>
        <h2 className="h-section mb-3">On-time rate by month due</h2>
        <LineChart points={c.months.map((m) => ({ label: m.label, value: m.rate ?? 0, detail: `${m.label}: ${m.rate === null ? "nothing due yet" : `${m.rate}% of ${m.decided}`}` }))} unit="% on time" ariaLabel="On-time filing rate by month" />
        <TableView table={t("months")} />
      </Card>
      <Card className="overflow-x-auto">
        <h2 className="h-section mb-3">Per client</h2>
        <table className="table">
          <thead><tr><th>Client</th><th>On time</th><th>Late</th><th>Overdue</th><th>Not due yet</th><th>Rate</th></tr></thead>
          <tbody>{c.perClient.map((r) => <tr key={r.clientId}><td><Link className="font-semibold hover:underline" href={`/app/clients/${r.clientId}`}>{r.client}</Link></td><td>{r.tally.onTime}</td><td>{r.tally.late}</td><td>{r.tally.overdue}</td><td>{r.tally.open}</td><td>{pctText(r.rate)}</td></tr>)}</tbody>
        </table>
        <TableView table={t("client")} />
      </Card>
      <Card className="overflow-x-auto">
        <h2 className="h-section mb-3">By filing</h2>
        <table className="table">
          <thead><tr><th>Filing</th><th>On time</th><th>Late</th><th>Overdue</th><th>Not due yet</th><th>Rate</th></tr></thead>
          <tbody>{c.perKind.map((r) => <tr key={r.kind}><td>{r.kind}</td><td>{r.tally.onTime}</td><td>{r.tally.late}</td><td>{r.tally.overdue}</td><td>{r.tally.open}</td><td>{pctText(r.rate)}</td></tr>)}</tbody>
        </table>
        <TableView table={t("kind")} />
      </Card>
    </div>
  );
}

async function Hr({ ctx, f }: { ctx: Ctx; f: Filters }) {
  const leaveOn = await isFeatureOn("leave", ctx.consultancyId, ctx.plan);
  const h = await hrReport(db, ctx, f, { leave: leaveOn });
  const t = (id: string) => h.tables.find((x) => x.id === id);
  const maxDays = Math.max(1, ...h.byType.map((r) => r.days));
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Headcount now" value={h.numbers.headcountNow} tone="blue" hint={`${h.numbers.headcountStart} at the start`} />
        <Stat label="Joiners" value={h.numbers.joiners} tone="green" />
        <Stat label="Leavers" value={h.numbers.leavers} tone={h.numbers.leavers ? "red" : "green"} />
        <Stat label="Attrition" value={h.numbers.attritionPct === null ? "-" : `${h.numbers.attritionPct}%`} tone="blue" hint="Leavers over average headcount" />
      </div>
      <Card className="overflow-x-auto">
        <h2 className="h-section mb-3">Per client</h2>
        <table className="table">
          <thead><tr><th>Client</th><th>At start</th><th>Joiners</th><th>Leavers</th><th>Now</th><th>Attrition</th></tr></thead>
          <tbody>{h.perClient.map((c) => <tr key={c.clientId}><td>{c.client}</td><td>{c.headcountStart}</td><td>{c.joiners}</td><td>{c.leavers}</td><td>{c.headcountNow}</td><td>{c.attritionPct === null ? "-" : `${c.attritionPct}%`}</td></tr>)}</tbody>
        </table>
        <TableView table={t("client")!} />
      </Card>
      {leaveOn && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <h2 className="h-section mb-1">Approved leave by type</h2>
            <p className="dim mb-3 text-sm">{h.totalLeaveDays} days approved in this period.</p>
            {h.byType.length === 0 ? <p className="dim text-sm">No approved leave starts in this period.</p> : <div className="grid gap-2">{h.byType.map((r) => <Bar key={r.label} label={r.label} value={r.days} max={maxDays} text={`${r.days} days`} />)}</div>}
            <TableView table={t("leave-type")!} />
          </Card>
          <Card>
            <h2 className="h-section mb-3">Leave by month</h2>
            <BarChart points={h.leaveMonths.map((m) => ({ label: m.label, value: m.days, detail: `${m.label}: ${m.days} days` }))} unit="days" ariaLabel="Approved leave days by month" />
            <TableView table={t("leave-month")!} />
          </Card>
          <Card>
            <h2 className="h-section mb-3">Leave by weekday</h2>
            <BarChart points={WEEKDAYS.map((w, i) => ({ label: w, value: h.byWeekday[i]!, detail: `${w}: ${h.byWeekday[i]} requests start` }))} unit="requests" ariaLabel="Leave requests by weekday of the first day" />
            <TableView table={t("leave-weekday")!} />
          </Card>
        </div>
      )}
    </div>
  );
}
