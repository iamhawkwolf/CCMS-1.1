import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { checkEnv } from "@/lib/ops/env";
import { jobProblems } from "@/lib/ops/health";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
const digest = (s: string): Buffer => createHash("sha256").update(s).digest();

/**
 * Point an uptime monitor at this.
 *   /api/health            public: 200 when the site and database answer, 503 when the database does not. Reveals nothing else.
 *   /api/health?deep=1     with `Authorization: Bearer $CRON_SECRET`: also checks that the scheduler is still running, that no job is
 *                          failing, that no migration is half-applied, and lists the settings problems (names only, never values).
 *                          Answers 503 on any problem so a monitor on this URL also alerts when background work stops.
 */
export async function GET(req: Request): Promise<Response> {
  try { await db.$queryRaw`SELECT 1`; } catch { return Response.json({ status: "down" }, { status: 503, headers: NO_STORE }); }
  if (new URL(req.url).searchParams.get("deep") !== "1") return Response.json({ status: "ok" }, { headers: NO_STORE });

  const secret = process.env.CRON_SECRET;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!secret || secret.length < 16 || !timingSafeEqual(digest(given), digest(secret))) return Response.json({ status: "ok" }, { headers: NO_STORE });

  const now = new Date();
  const [jobs, failedMigrations] = await Promise.all([
    db.jobState.findMany({ select: { name: true, lastFinishedAt: true, lastOk: true, lastError: true } }),
    db.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL`.then((r) => Number(r[0]?.n ?? 0)).catch(() => 0),
  ]);
  const problems = jobProblems(jobs, now);
  const settings = checkEnv(process.env, process.env.NODE_ENV === "production").map((p) => ({ level: p.level, key: p.key }));
  const bad = problems.length > 0 || failedMigrations > 0 || settings.some((s) => s.level === "error");
  return Response.json({ status: bad ? "degraded" : "ok", time: now.toISOString(), jobs: problems, failedMigrations, settings }, { status: bad ? 503 : 200, headers: NO_STORE });
}
