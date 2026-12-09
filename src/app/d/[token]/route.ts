import { publicLinkGate } from "@/lib/auth/limits";
import { consultancyPaused, pausedResponse } from "@/lib/owner/paused";
import { db } from "@/lib/db";
import { openDocLink } from "@/lib/docs/service";
import { getStore } from "@/lib/storage";

// The public face of a shared letter: anyone with the link, until it expires or is revoked. Every open is counted.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const limited = await publicLinkGate();
  if (limited) return limited;
  const found = await openDocLink(db, token);
  const gone = () => new Response("This link is not available. It may have expired or been withdrawn.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  if (!found) return gone();
  if (await consultancyPaused(found.doc.consultancyId)) return pausedResponse();
  const data = await getStore().get(found.doc.fileKey).catch(() => null);
  if (!data) return gone();
  return new Response(new Uint8Array(data), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${found.doc.fileName}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
}
