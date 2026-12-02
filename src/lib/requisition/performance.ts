// T32: how each recruiter (the person a requisition is assigned to) is doing. Pure functions; the page loads the rows.
import type { ProfileStage, RequisitionStatus } from "@prisma/client";
import { isOverdue } from "./rules";

/** How far a profile got, ignoring rejection: 0 submitted, 1 shortlisted, 2 interview, 3 offered, 4 joined. */
const RANK: Record<ProfileStage, number> = { SUBMITTED: 0, SHORTLISTED: 1, INTERVIEW_SCHEDULED: 2, OFFERED: 3, JOINED: 4, REJECTED: -1 };

/** The furthest stage a profile ever reached, from its current stage and every stage in its history. A later rejection does not undo it. */
export function furthestRank(current: ProfileStage, history: readonly ProfileStage[]): number {
  return Math.max(0, RANK[current], ...history.map((s) => RANK[s]));
}

export interface PerfRequisition { id: string; ownerId: string | null; status: RequisitionStatus; createdAt: Date; deadline: Date | null }
/** `fit` is the 0 to 100 match score of the profile against its requisition, or null when it could not be scored. */
export interface PerfProfile { requisitionId: string; submittedAt: Date; rank: number; fit: number | null }

export interface PerfRow {
  ownerId: string | null;
  /** Requisitions assigned to this person and still open or on hold, and how many of those are past their deadline. */
  open: number;
  overdue: number;
  /** Requisitions assigned to this person that were filled. */
  filled: number;
  submitted: number;
  shortlisted: number;
  interviewed: number;
  offered: number;
  joined: number;
  /** Shortlisted as a share of submitted, whole percent, or null with nothing submitted. */
  shortlistRate: number | null;
  /** Average match of what was submitted, whole percent, or null when nothing could be scored. */
  avgFit: number | null;
  /** Average days from a requisition being logged to its first profile going to the client. */
  avgDaysToFirst: number | null;
}

const DAY = 86_400_000;
const pct = (a: number, b: number): number | null => (b === 0 ? null : Math.round((a / b) * 100));

/**
 * One row per recruiter (and one for requisitions with nobody assigned). Profiles count when they were submitted inside
 * [from, to]; requisition counts (open, overdue, filled) are as of now.
 */
export function buildPerformance(reqs: readonly PerfRequisition[], profiles: readonly PerfProfile[], from: Date, to: Date, now: Date): PerfRow[] {
  const ownerOf = new Map(reqs.map((r) => [r.id, r.ownerId] as const));
  const rows = new Map<string | null, PerfRow & { fits: number[]; firsts: number[] }>();
  const row = (id: string | null) => {
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { ownerId: id, open: 0, overdue: 0, filled: 0, submitted: 0, shortlisted: 0, interviewed: 0, offered: 0, joined: 0, shortlistRate: null, avgFit: null, avgDaysToFirst: null, fits: [], firsts: [] }));
    return r;
  };

  const firstSubmit = new Map<string, Date>();
  const createdAt = new Map(reqs.map((r) => [r.id, r.createdAt] as const));
  for (const p of profiles) {
    // A profile dated before its requisition (imported or back-dated) is not the first response to it.
    if (p.submittedAt < (createdAt.get(p.requisitionId) ?? p.submittedAt)) continue;
    const cur = firstSubmit.get(p.requisitionId);
    if (!cur || p.submittedAt < cur) firstSubmit.set(p.requisitionId, p.submittedAt);
  }
  for (const r of reqs) {
    const o = row(r.ownerId);
    if (r.status === "OPEN" || r.status === "ON_HOLD") {
      o.open++;
      if (isOverdue(r, now)) o.overdue++;
    } else if (r.status === "CLOSED") o.filled++;
    const first = firstSubmit.get(r.id);
    if (first && r.createdAt >= from && r.createdAt <= to) o.firsts.push(Math.max(0, (first.getTime() - r.createdAt.getTime()) / DAY));
  }
  for (const p of profiles) {
    if (p.submittedAt < from || p.submittedAt > to || !ownerOf.has(p.requisitionId)) continue;
    const o = row(ownerOf.get(p.requisitionId) ?? null);
    o.submitted++;
    if (p.rank >= 1) o.shortlisted++;
    if (p.rank >= 2) o.interviewed++;
    if (p.rank >= 3) o.offered++;
    if (p.rank >= 4) o.joined++;
    if (p.fit !== null) o.fits.push(p.fit);
  }
  return [...rows.values()].map(({ fits, firsts, ...o }) => ({
    ...o,
    shortlistRate: pct(o.shortlisted, o.submitted),
    avgFit: fits.length ? Math.round(fits.reduce((a, b) => a + b, 0) / fits.length) : null,
    avgDaysToFirst: firsts.length ? Math.round((firsts.reduce((a, b) => a + b, 0) / firsts.length) * 10) / 10 : null,
  }));
}
