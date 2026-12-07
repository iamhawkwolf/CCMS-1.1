import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { reportPdf, reportPdfResponse } from "@/lib/reports/pdf";
import { findReport } from "@/lib/reports/service";

export const dynamic = "force-dynamic";

/** The report as a PDF for staff, drafts included, limited to the clients they may see (a draft shows the numbers as last refreshed). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  const { id } = await params;
  const r = await findReport(db, ctx, id);
  if (!r) return new Response("Not found", { status: 404 });
  const c = await db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId } });
  return reportPdfResponse(await reportPdf(r, c));
}
