import { describe, expect, it } from "vitest";
import { jobProblems } from "./health";

const now = new Date("2026-12-07T10:00:00Z");
const ago = (m: number) => new Date(now.getTime() - m * 60_000);

describe("jobProblems", () => {
  it("is quiet when delivery ran a minute ago", () => {
    expect(jobProblems([{ name: "deliver", lastFinishedAt: ago(1), lastOk: true, lastError: null }], now)).toEqual([]);
  });
  it("says the scheduler is not set up when delivery never ran", () => {
    expect(jobProblems([], now)[0]?.problem).toMatch(/never run/);
  });
  it("says it stopped after ten minutes of silence", () => {
    expect(jobProblems([{ name: "deliver", lastFinishedAt: ago(25), lastOk: true, lastError: null }], now)[0]?.problem).toMatch(/25 minutes ago/);
  });
  it("reports a job that failed, with the reason", () => {
    const p = jobProblems([{ name: "deliver", lastFinishedAt: ago(1), lastOk: true, lastError: null }, { name: "monthly-reports", lastFinishedAt: ago(5), lastOk: false, lastError: "boom" }], now);
    expect(p).toEqual([{ job: "monthly-reports", problem: "failed last time: boom" }]);
  });
});
