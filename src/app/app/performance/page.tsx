import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { requisitionClientIds } from "@/lib/services/requisition-admin";
import { scoreCandidate } from "@/lib/candidate/match";
import { buildPerformance, furthestRank, type PerfRow } from "@/lib/requisition/performance";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Recruiter performance" };

const RANGES = [{ days: 30, label: "Last 30 days" }, { days: 90, label: "Last 90 days" }, { days: 180, label: "Last 6 months" }, { days: 365, label: "Last year" }] as const;
const LIMIT = 3000;

const dash = (v: number | null, suffix = "") => (v === null ? <span className="faint">–</span> : `${v}${suffix}`);

// T32: what each recruiter has done. Admins see everyone; a consultant sees only their own numbers.
export default async function Performance({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const ctx = await requireStaff();
  const { days: dayText } = await searchParams;
  const days = RANGES.find((r) => String(r.days) === dayText)?.days ?? 90;
  const now = new Date();
  const from = new Date(now.getTime() - days * 86_400_000);
  const ids = await requisitionClientIds(ctx);
  const own = ctx.role === "ADMIN" ? {} : { ownerId: ctx.userId };

  const reqs = await db.requisition.findMany({
    where: { clientId: { in: ids }, consultancyId: ctx.consultancyId, ...own },
    take: LIMIT,
    select: {
      id: true, ownerId: true, status: true, createdAt: true, deadline: true, skills: true, location: true, experienceMin: true, experienceMax: true, noticeMaxDays: true, budgetMax: true,
      profiles: { where: { submittedAt: { gte: new Date(now.getTime() - 400 * 86_400_000) } }, select: { requisitionId: true, submittedAt: true, stage: true, experienceYears: true, noticeDays: true, expectedCtc: true, events: { select: { toStage: true } }, candidate: { select: { skills: true, location: true } } } },
    },
  });
  const profiles = reqs.flatMap((r) => r.profiles.map((p) => ({
    requisitionId: r.id,
    submittedAt: p.submittedAt,
    rank: furthestRank(p.stage, p.events.map((e) => e.toStage)),
    fit: scoreCandidate(r, { skills: p.candidate?.skills ?? [], location: p.candidate?.location ?? null, experienceYears: p.experienceYears === null ? null : Number(p.experienceYears), noticeDays: p.noticeDays, expectedCtc: p.expectedCtc }).score,
  })));
  const rows = buildPerformance(reqs, profiles, from, now, now);
  const people = await db.user.findMany({ where: { consultancyId: ctx.consultancyId, role: { not: "CLIENT_USER" } }, select: { id: true, name: true } });
  const nameOf = new Map(people.map((u) => [u.id, u.name]));
  const label = (r: PerfRow) => (r.ownerId ? (nameOf.get(r.ownerId) ?? "Former team member") : "Not assigned to anyone");
  const sorted = [...rows].sort((a, b) => b.submitted - a.submitted || label(a).localeCompare(label(b)));
  const sum = (k: "open" | "overdue" | "filled" | "submitted" | "shortlisted" | "interviewed" | "offered" | "joined") => rows.reduce((t, r) => t + r[k], 0);

  return (
    <>
      <PageHeader eyebrow="Requisitions" title="Recruiter performance">
        <div className="flex flex-wrap gap-1.5">
          {RANGES.map((r) => <Link key={r.days} href={`/app/performance?days=${r.days}`} className="chip" aria-current={r.days === days ? "true" : undefined}>{r.label}</Link>)}
        </div>
      </PageHeader>
      <p className="dim mb-4 text-sm">
        {ctx.role === "ADMIN" ? "Each recruiter's requisitions and the candidates they submitted" : "Your requisitions and the candidates you submitted"} in the last {days} days. Candidates are counted by the furthest stage they reached, so a later rejection does not take away a shortlist. Open, overdue and filled are as of today.
      </p>
      {sorted.length === 0 ? <Empty title="No requisitions yet" hint="Numbers appear once requisitions are assigned and candidates are submitted." /> : (
        <Card className="overflow-x-auto !p-2">
          <table className="table">
            <thead>
              <tr><th>Recruiter</th><th>Open</th><th>Overdue</th><th>Filled</th><th>Submitted</th><th>Shortlisted</th><th>Interviewed</th><th>Offered</th><th>Joined</th><th title="Average of how well each submitted candidate fits the requisition">Avg match</th><th title="Days from logging a requisition to the first candidate going to the client">Days to first profile</th></tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.ownerId ?? "none"}>
                  <td className="font-semibold">{label(r)}</td>
                  <td>{r.open}</td>
                  <td>{r.overdue > 0 ? <Badge tone="red">{r.overdue}</Badge> : 0}</td>
                  <td>{r.filled}</td>
                  <td>{r.submitted}</td>
                  <td>{r.shortlisted}{r.shortlistRate !== null && <span className="faint"> ({r.shortlistRate}%)</span>}</td>
                  <td>{r.interviewed}</td>
                  <td>{r.offered}</td>
                  <td>{r.joined}</td>
                  <td>{r.avgFit === null ? dash(null) : <Badge tone={r.avgFit >= 70 ? "green" : r.avgFit >= 40 ? "blue" : "red"}>{r.avgFit}%</Badge>}</td>
                  <td>{dash(r.avgDaysToFirst)}</td>
                </tr>
              ))}
            </tbody>
            {sorted.length > 1 && (
              <tfoot>
                <tr className="font-semibold"><td>Everyone</td><td>{sum("open")}</td><td>{sum("overdue")}</td><td>{sum("filled")}</td><td>{sum("submitted")}</td><td>{sum("shortlisted")}</td><td>{sum("interviewed")}</td><td>{sum("offered")}</td><td>{sum("joined")}</td><td /><td /></tr>
              </tfoot>
            )}
          </table>
        </Card>
      )}
      {reqs.length >= LIMIT && <p className="faint mt-3 text-xs">Showing the first {LIMIT} requisitions only.</p>}
    </>
  );
}
