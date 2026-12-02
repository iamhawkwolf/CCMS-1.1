// The hiring pipeline of one requisition, counted for the dashboard. Pure: profiles in, numbers out.
import { daysUntil } from "@/lib/time";

export const PIPELINE_STAGES = ["SUBMITTED", "SHORTLISTED", "INTERVIEW_SCHEDULED", "OFFERED", "JOINED"] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export interface PipelineProfile { stage: string; stageChangedAt: Date }

export interface Pipeline {
  counts: Record<PipelineStage, number>;
  rejected: number;
  /** Profiles the client has not acted on yet (stage Submitted). */
  awaitingClient: number;
  /** Whole days the longest-waiting profile has been with the client, or null when nothing is waiting. */
  oldestWaitingDays: number | null;
}

export function summarizePipeline(profiles: PipelineProfile[], now: Date): Pipeline {
  const counts = { SUBMITTED: 0, SHORTLISTED: 0, INTERVIEW_SCHEDULED: 0, OFFERED: 0, JOINED: 0 } as Record<PipelineStage, number>;
  let rejected = 0;
  let oldest: Date | null = null;
  for (const p of profiles) {
    if (p.stage === "REJECTED") rejected++;
    else if (p.stage in counts) counts[p.stage as PipelineStage]++;
    if (p.stage === "SUBMITTED" && (!oldest || p.stageChangedAt < oldest)) oldest = p.stageChangedAt;
  }
  return { counts, rejected, awaitingClient: counts.SUBMITTED, oldestWaitingDays: oldest ? Math.max(0, -daysUntil(oldest, now)) : null };
}
