import { publicLinkGate } from "@/lib/auth/limits";
import { consultancyPaused, pausedResponse } from "@/lib/owner/paused";
import { db } from "@/lib/db";
import { detectFile } from "@/lib/vault/rules";
import { openVaultLink, vaultFile } from "@/lib/vault/service";

// The public face of a shared vault document: anyone with the link, until it expires or is withdrawn. Every open is logged.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const limited = await publicLinkGate();
  if (limited) return limited;
  const gone = () => new Response("This link is not available. It may have expired or been withdrawn.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  const found = await openVaultLink(db, token);
  if (!found) return gone();
  if (await consultancyPaused(found.consultancyId)) return pausedResponse();
  const data = await vaultFile(found.version.fileKey);
  if (!data) return gone();
  const inline = detectFile(found.version.fileName, new Uint8Array(data))?.inline ?? false;
  return new Response(new Uint8Array(data), { headers: { "content-type": found.version.contentType, "content-disposition": `${inline ? "inline" : "attachment"}; filename="${found.version.fileName.replace(/"/g, "")}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
}
