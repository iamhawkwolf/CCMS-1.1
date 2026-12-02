import { describe, expect, it } from "vitest";
import { summarizePipeline } from "./pipeline";

const now = new Date("2026-12-02T10:00:00+05:30");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);

describe("summarizePipeline", () => {
  it("counts each stage and keeps rejected apart", () => {
    const p = summarizePipeline(
      [
        { stage: "SUBMITTED", stageChangedAt: ago(1) },
        { stage: "SUBMITTED", stageChangedAt: ago(5) },
        { stage: "SHORTLISTED", stageChangedAt: ago(2) },
        { stage: "INTERVIEW_SCHEDULED", stageChangedAt: ago(2) },
        { stage: "JOINED", stageChangedAt: ago(9) },
        { stage: "REJECTED", stageChangedAt: ago(3) },
      ],
      now,
    );
    expect(p.counts).toEqual({ SUBMITTED: 2, SHORTLISTED: 1, INTERVIEW_SCHEDULED: 1, OFFERED: 0, JOINED: 1 });
    expect(p.rejected).toBe(1);
    expect(p.awaitingClient).toBe(2);
  });

  it("reports how long the longest-waiting profile has been with the client", () => {
    expect(summarizePipeline([{ stage: "SUBMITTED", stageChangedAt: ago(1) }, { stage: "SUBMITTED", stageChangedAt: ago(6) }], now).oldestWaitingDays).toBe(6);
  });

  it("has no waiting time when nothing is waiting, and handles an empty requisition", () => {
    expect(summarizePipeline([{ stage: "SHORTLISTED", stageChangedAt: ago(4) }], now).oldestWaitingDays).toBeNull();
    const e = summarizePipeline([], now);
    expect(e.awaitingClient).toBe(0);
    expect(e.oldestWaitingDays).toBeNull();
  });
});
