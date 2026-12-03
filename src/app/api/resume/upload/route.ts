import { randomUUID } from "node:crypto";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getCtx } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { sameOrigin } from "@/lib/auth/origin";
import { loadRequisitionFor } from "@/lib/services/requisition-admin";
import { uploadKeyPattern } from "@/lib/services/resume-intake";
import { MAX_RESUME_BYTES, MIME, detectKind } from "@/lib/resume/file";
import { getStore } from "@/lib/storage";

// T7.3: resumes go straight from the browser to storage, so the size is not limited by the serverless request cap.
//   JSON body       -> Vercel Blob: we only hand out a short-lived upload token, after checking who is asking and for what.
//   multipart body  -> our own disk (development or a self-hosted server): we receive the file and store it.
// Either way the file is only read when the page then asks the server to process it (registerUploadedResume).

export const maxDuration = 60;
/** What the page sends instead of a requisition id when the resume is for the Candidates tab. */
const POOL = "pool";
const deny = (status: number, msg: string) => Response.json({ error: msg }, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: Request): Promise<Response> {
  const type = req.headers.get("content-type") ?? "";

  if (type.includes("application/json")) {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return deny(400, "Direct upload is not set up here.");
    const body = (await req.json().catch(() => null)) as HandleUploadBody | null;
    if (!body || typeof body !== "object" || typeof (body as { type?: unknown }).type !== "string") return deny(400, "Bad request.");
    // Vercel's "upload finished" call carries a signature that handleUpload checks itself; it has no cookies, so no session check.
    const isToken = body.type === "blob.generate-client-token";
    if (isToken) {
      if (!sameOrigin(req)) return deny(403, "Not allowed.");
    }
    try {
      const out = await handleUpload({
        body,
        request: req,
        onBeforeGenerateToken: async (pathname, clientPayload) => {
          const ctx = await getCtx();
          if (!ctx || ctx.role === "CLIENT_USER") throw new Error("Not allowed.");
          // POOL: a resume for the Candidates tab, not for any requisition (needs the right to manage candidates).
          const toPool = String(clientPayload ?? "") === POOL;
          if (!can(ctx.role, toPool ? "candidates.manage" : "requisitions.manage")) throw new Error("Not allowed.");
          const requisition = toPool ? null : await loadRequisitionFor(ctx, String(clientPayload ?? ""));
          if (!toPool && (!requisition || requisition.status !== "OPEN")) throw new Error("That requisition is not open to new candidates.");
          if (!uploadKeyPattern(ctx.consultancyId).test(pathname)) throw new Error("Bad file name.");
          return {
            allowedContentTypes: ["application/pdf", MIME.docx, "application/octet-stream"],
            maximumSizeInBytes: MAX_RESUME_BYTES,
            addRandomSuffix: false,
            allowOverwrite: false,
            validUntil: Date.now() + 10 * 60_000,
            tokenPayload: JSON.stringify({ u: ctx.userId, r: requisition?.id ?? null }),
          };
        },
      });
      return Response.json(out, { headers: { "cache-control": "no-store" } });
    } catch (e) {
      return deny(400, e instanceof Error ? e.message : "Upload refused.");
    }
  }

  // Disk mode.
  if (process.env.BLOB_READ_WRITE_TOKEN) return deny(400, "Use direct upload.");
  if (!sameOrigin(req)) return deny(403, "Not allowed.");
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return deny(401, "Not allowed.");
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_RESUME_BYTES + 64 * 1024) return deny(413, "The file is too large.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const target = String(form?.get("requisitionId") ?? "");
  if (target === POOL) {
    if (!can(ctx.role, "candidates.manage")) return deny(401, "Not allowed.");
    if (!(file instanceof File)) return deny(400, "Choose a file.");
  } else {
    if (!can(ctx.role, "requisitions.manage")) return deny(401, "Not allowed.");
    const requisition = form ? await loadRequisitionFor(ctx, target) : null;
    if (!(file instanceof File) || !requisition || requisition.status !== "OPEN") return deny(400, "That requisition is not open to new candidates.");
  }
  if (file.size === 0 || file.size > MAX_RESUME_BYTES) return deny(413, "The file is empty or too large.");
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = detectKind(buf); // by the file's first bytes, never its name or declared type
  if (!kind) return deny(400, "Only PDF and Word (.docx) resumes are accepted.");
  const key = `${ctx.consultancyId}/resumes/${randomUUID()}.${kind}`;
  await getStore().put(key, buf, MIME[kind]);
  return Response.json({ key }, { headers: { "cache-control": "no-store" } });
}
