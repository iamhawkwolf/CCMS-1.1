import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { toCsv } from "@/lib/hr/csv";
import { isFeatureOn } from "@/lib/features/server";
import { analyticsFileName, isSection, resolveRange } from "@/lib/analytics/rules";
import { sectionTables } from "@/lib/analytics/load";
import { withBom } from "@/lib/search/rules";
import { istDateKey } from "@/lib/time";

export const dynamic = "force-dynamic";

/** Every table of one report section as a single CSV (T23.8), for staff, limited to the clients they may see. Written to the audit log. */
export async function GET(req: Request, { params }: { params: Promise<{ section: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  if (!(await isFeatureOn("analytics", ctx.consultancyId, ctx.plan))) return new Response("Not found", { status: 404 });
  const { section } = await params;
  if (!isSection(section)) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const clientId = q.get("client") || null;
  if (clientId && !(await db.client.findFirst({ where: { id: clientId, consultancyId: ctx.consultancyId }, select: { id: true } }))) return new Response("Not found", { status: 404 });
  const now = new Date();
  const range = resolveRange(q.get("range"), q.get("from"), q.get("to"), now);
  const tables = await sectionTables(db, ctx, section, { range, clientId }, now);
  if (!tables) return new Response("Not found", { status: 404 });
  const rows: Array<Array<string | number | null>> = [[`Report: ${section}`, range.label], []];
  for (const t of tables) rows.push([t.title], t.header, ...t.rows, []);
  await audit(ctx.consultancyId, ctx.userId, "export.download", "Analytics", section, { kind: `analytics-${section}`, client: clientId, range: range.label });
  return new Response(withBom(toCsv(rows)), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${analyticsFileName(section, istDateKey(now))}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
}
