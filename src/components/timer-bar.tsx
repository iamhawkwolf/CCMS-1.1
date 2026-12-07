import Link from "next/link";
import { db } from "@/lib/db";
import type { Ctx } from "@/lib/auth/context";
import { budgetWarnings, runningEntry } from "@/lib/timetrack/service";
import { stopTimerAction } from "@/app/app/time/actions";
import { TimerClock } from "./timer-clock";

/** The strip at the top of every staff screen while a timer is running: what it is on, how long, and a Stop button. */
export async function TimerBar({ ctx }: { ctx: Ctx }) {
  const running = await runningEntry(db, ctx);
  if (!running) return null;
  const warnings = await budgetWarnings(db, ctx, running.taskId, new Date());
  return (
    <div className="glass-flat mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm" role="status" aria-label="Timer running">
      <span className="badge b-green">Timer</span>
      <Link className="font-medium hover:underline" href={`/app/tasks/${running.taskId}`}>{running.task.title}</Link>
      <span className="dim">{running.task.client.name}</span>
      <strong className="text-base"><TimerClock since={running.startedAt.toISOString()} /></strong>
      {warnings.map((w) => <span key={w} className="badge b-red" style={{ textTransform: "none" }}>{w}</span>)}
      <form action={stopTimerAction.bind(null, "/app/time")} className="ml-auto"><button className="btn btn-sm btn-danger" type="submit">Stop</button></form>
    </div>
  );
}
