import { publicLinkGate } from "@/lib/auth/limits";
import { db } from "@/lib/db";
import { reportPdf, reportPdfResponse } from "@/lib/reports/pdf";
import { loadByToken } from "@/lib/reports/service";

export const dynamic = "force-dynamic";

// What a client opens from the link in an email or message. A report that has not been sent is never shown.
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const limited = await publicLinkGate();
  if (limited) return limited;
  const r = await loadByToken(db, token);
  if (!r) return new Response("Not found", { status: 404 });
  return reportPdfResponse(await reportPdf(r, r.client.consultancy, r.sentAt ?? undefined));
}
