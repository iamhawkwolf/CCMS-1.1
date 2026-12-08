import { headers } from "next/headers";
import { consultancyPaused, pausedResponse } from "@/lib/owner/paused";
import { publicLinkGate } from "@/lib/auth/limits";
import { loadPackForToken, recordPackView } from "@/lib/services/share-pack";
import { buildProfilesPdf, pdfResponse } from "@/lib/services/sheet-pdf";

// The branded, watermarked profile PDF behind a shared link. Same rules as the page: a changed, expired or withdrawn
// link is "not found", and only candidates in this pack can be downloaded. ?c=<profile> gives one; none gives the whole pack.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const limited = await publicLinkGate();
  if (limited) return limited;
  const loaded = await loadPackForToken(token);
  if (!loaded) return new Response("Not found", { status: 404 });
  const { pack, consultancy } = loaded;
  if (await consultancyPaused(consultancy.id)) return pausedResponse();
  const inPack = pack.items.map((i) => i.profileId);
  const c = new URL(req.url).searchParams.get("c");
  if (c && !inPack.includes(c)) return new Response("Not found", { status: 404 });
  const ids = c ? [c] : inPack;
  const out = await buildProfilesPdf({ id: pack.requisitionId, consultancyId: pack.consultancyId, clientId: pack.requisition.clientId }, consultancy.plan, ids);
  if (!out.ok) return new Response("Not found", { status: 404 });
  const h = await headers();
  await recordPackView(pack.id, c, h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, h.get("user-agent"));
  return pdfResponse(out);
}
