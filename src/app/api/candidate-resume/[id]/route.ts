import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { getStore } from "@/lib/storage";
import { MIME, type ResumeKind } from "@/lib/resume/file";

// The resume kept on a candidate record (uploaded from the Candidates tab). Consultancy staff only; client users never get the original file.
// The pool belongs to the whole consultancy, so any staff member who can open the candidate can download it, as with the candidate page itself.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER" || !can(ctx.role, "candidates.manage")) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const c = await db.candidate.findFirst({ where: { id, consultancyId: ctx.consultancyId }, select: { id: true, resumeKey: true, resumeName: true, resumeSha256: true } });
  if (!c?.resumeKey) return new Response("Not found", { status: 404 });
  const data = await getStore().get(c.resumeKey);
  if (!data) return new Response("Not found", { status: 404 });
  // The file must be exactly what arrived. If it was swapped or damaged in storage, say so instead of handing it out.
  if (c.resumeSha256 && createHash("sha256").update(data).digest("hex") !== c.resumeSha256) {
    await audit(ctx.consultancyId, ctx.userId, "resume.integrity_failed", "Candidate", c.id);
    return new Response("This file failed its integrity check and was not released. Ask an admin.", { status: 409, headers: { "cache-control": "no-store" } });
  }
  await audit(ctx.consultancyId, ctx.userId, "resume.download", "Candidate", c.id);
  const ext = c.resumeKey.split(".").pop() as ResumeKind;
  const name = (c.resumeName ?? `resume.${ext}`).replace(/[^\w.\- ]/g, "_");
  return new Response(new Uint8Array(data), { headers: { "content-type": MIME[ext] ?? "application/octet-stream", "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
