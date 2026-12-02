import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { toCsv } from "@/lib/candidate/csv";

// The list of rows an import skipped, as a CSV. Staff of the same consultancy only.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx || !can(ctx.role, "candidates.manage")) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const imp = await db.candidateImport.findFirst({ where: { id, consultancyId: ctx.consultancyId, status: "DONE" }, select: { fileName: true, result: true } });
  const report = ((imp?.result ?? {}) as { report?: string[][] }).report;
  if (!imp || !report) return new Response("Not found", { status: 404 });
  const name = imp.fileName.replace(/\.[^.]+$/, "").replace(/[^\w.\- ]/g, "_").slice(0, 80) || "import";
  return new Response(toCsv(report), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name} - skipped rows.csv"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
