import Link from "next/link";
import { db } from "@/lib/db";
import type { Ctx } from "@/lib/auth/context";
import { formatRupees } from "@/lib/billing/gst";
import { monthLabel } from "@/lib/reports/rules";
import { overview, portalFeatures } from "@/lib/portal/service";
import { Badge, Card, fmtDate } from "@/components/ui";

const when = (d: Date): string => d.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** The top of the portal home (T27.1): what needs the client's action, upcoming interviews and invoices due. The requisition list below it is unchanged. */
export async function PortalOverview({ ctx }: { ctx: Ctx & { clientId: string } }) {
  const f = await portalFeatures(ctx);
  const o = await overview(db, ctx, f);
  const nothing = o.actions.length === 0;
  return (
    <div className="mb-6 grid gap-4">
      <Card>
        <h2 className="h-section mb-2">{nothing ? "You are all caught up" : "Needs your attention"}</h2>
        {nothing ? <p className="dim text-sm">Nothing is waiting for you. {ctx.consultancyName} will tell you here when something is.</p> : (
          <ul className="grid gap-2">{o.actions.map((a) => <li key={a.text}><Link href={a.href} className="flex items-center gap-2 hover:underline"><Badge tone={a.tone}>{a.tone === "red" ? "urgent" : "to do"}</Badge>{a.text}</Link></li>)}</ul>
        )}
      </Card>
      {(o.interviews.length > 0 || o.invoicesDue.length > 0 || o.latestReport) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {o.interviews.length > 0 && (
            <Card>
              <h2 className="h-section mb-2">Upcoming interviews</h2>
              <ul className="grid gap-2 text-sm">{o.interviews.map((i) => <li key={i.id}><span className="font-semibold">{i.candidate}</span> <span className="faint">for {i.role}</span><div className="faint text-xs">{when(i.at)}{i.mode ? ` · ${i.mode.toLowerCase()}` : ""}{i.location ? ` · ${i.location}` : ""}</div></li>)}</ul>
            </Card>
          )}
          {o.invoicesDue.length > 0 && (
            <Card>
              <h2 className="h-section mb-2">Invoices to pay</h2>
              <ul className="grid gap-2 text-sm">{o.invoicesDue.map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2"><span>{i.number} <span className="faint">due {fmtDate(i.dueDate)}</span></span><span className="flex items-center gap-2">{formatRupees(i.balancePaise)}{i.state === "overdue" && <Badge tone="red">overdue</Badge>}</span></li>)}</ul>
              <p className="mt-2 text-sm"><Link className="underline" href="/portal/invoices">All invoices and payment options</Link></p>
            </Card>
          )}
          {o.latestReport && (
            <Card>
              <h2 className="h-section mb-2">Latest report</h2>
              <p className="text-sm"><Link className="underline" href={`/r/${o.latestReport.shareToken}`}>{monthLabel(o.latestReport.period)}</Link> <span className="faint">· <Link className="underline" href="/portal/reports">all reports</Link></span></p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
