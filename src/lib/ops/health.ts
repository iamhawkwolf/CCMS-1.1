// What the health check decides (T29.4, T29.5): is the site up, and is the background work still running.

export interface JobRow { name: string; lastFinishedAt: Date | null; lastOk: boolean | null; lastError: string | null }

/** The queue is drained every minute, so no finish for this long means the scheduler has stopped. */
export const SCHEDULER_STALE_MS = 10 * 60_000;

export interface JobProblem { job: string; problem: string }

export function jobProblems(rows: readonly JobRow[], now: Date): JobProblem[] {
  const out: JobProblem[] = [];
  const deliver = rows.find((r) => r.name === "deliver");
  if (!deliver?.lastFinishedAt) out.push({ job: "deliver", problem: "has never run: the scheduler is not set up" });
  else if (now.getTime() - deliver.lastFinishedAt.getTime() > SCHEDULER_STALE_MS) out.push({ job: "deliver", problem: `last ran ${Math.round((now.getTime() - deliver.lastFinishedAt.getTime()) / 60_000)} minutes ago: the scheduler has stopped` });
  for (const r of rows) if (r.lastOk === false) out.push({ job: r.name, problem: `failed last time: ${(r.lastError ?? "no reason recorded").slice(0, 120)}` });
  return out;
}
