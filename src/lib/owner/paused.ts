// T45: a paused consultancy's public links (shared letters, invoices, reports, job links, interviews...) stop working with a clear notice.
import { db } from "@/lib/db";

export const PAUSED_TITLE = "This account is paused";
export const PAUSED_TEXT = "The consultancy behind this link has paused its Banyanroot account for now. Please contact them directly. Nothing has been deleted.";

/** True when the owner has paused this consultancy. One small query; call it after the link has been checked. */
export async function consultancyPaused(consultancyId: string): Promise<boolean> {
  const c = await db.consultancy.findUnique({ where: { id: consultancyId }, select: { status: true } });
  return c?.status === "SUSPENDED";
}

/** The answer a file or download link gives for a paused consultancy. */
export function pausedResponse(): Response {
  return new Response(`${PAUSED_TITLE}. ${PAUSED_TEXT}`, { status: 403, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
