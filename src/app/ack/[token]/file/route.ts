import { db } from "@/lib/db";
import { consultancyPaused, pausedResponse } from "@/lib/owner/paused";
import { blockedMs, clientIp, hit } from "@/lib/auth/limits";
import { ackFile } from "@/lib/hr/policy-service";

// The PDF behind an acknowledgement link, for the person who holds the link. Limited per address like the page itself.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const gone = () => new Response("This link is not available. It may have expired or been withdrawn.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  const ip = (await clientIp()) ?? "unknown";
  if ((await blockedMs([`publicLink:${ip}`])) > 0) return new Response("Too many tries. Please wait a little and try again.", { status: 429, headers: { "cache-control": "no-store" } });
  await hit("publicLink", ip);
  const file = await ackFile(db, token);
  if (!file) return gone();
  if (await consultancyPaused(file.consultancyId)) return pausedResponse();
  return new Response(new Uint8Array(file.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${file.name.replace(/[^\w.\- ]+/g, "_")}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
}
