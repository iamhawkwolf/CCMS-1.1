import { randomUUID } from "node:crypto";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { sameOrigin } from "@/lib/auth/origin";
import { blockedMs, clientIp, hit, keyFor } from "@/lib/auth/limits";
import { lockMessage } from "@/lib/auth/ratelimit";
import { loadPublicLink } from "@/lib/services/job-link";
import { uploadKeyPattern } from "@/lib/services/resume-intake";
import { MAX_RESUME_BYTES, MIME, detectKind } from "@/lib/resume/file";
import { getStore } from "@/lib/storage";

// T34: a candidate's resume, uploaded from a public job link. The same shape as the staff upload (/api/resume/upload):
//   JSON body       -> Vercel Blob: we hand out a short-lived upload token, after checking the link is live and the visitor is not over their limit.
//   multipart body  -> our own disk (development or a self-hosted server).
// The file is not trusted until the application is submitted: only then is it checked by its first bytes and read.
// The visitor's secret is the job link's token, sent as the client payload (Blob) or a form field (disk).

export const maxDuration = 60;
const deny = (status: number, msg: string) => Response.json({ error: msg }, { status, headers: { "cache-control": "no-store" } });

/** One upload costs one hit against the visitor's address. Returns an error message when they are over the limit. */
async function overLimit(): Promise<string | null> {
  const ip = await clientIp();
  if (!ip) return null;
  const wait = await blockedMs([keyFor("jobApply", ip)]);
  if (wait > 0) return lockMessage(wait);
  const locked = await hit("jobApply", ip);
  return locked > 0 ? lockMessage(locked) : null;
}

export async function POST(req: Request): Promise<Response> {
  const type = req.headers.get("content-type") ?? "";

  if (type.includes("application/json")) {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return deny(400, "Direct upload is not set up here.");
    const body = (await req.json().catch(() => null)) as HandleUploadBody | null;
    if (!body || typeof body !== "object" || typeof (body as { type?: unknown }).type !== "string") return deny(400, "Bad request.");
    // Vercel's "upload finished" call carries a signature that handleUpload checks itself.
    if (body.type === "blob.generate-client-token" && !sameOrigin(req)) return deny(403, "Not allowed.");
    try {
      const out = await handleUpload({
        body,
        request: req,
        onBeforeGenerateToken: async (pathname, clientPayload) => {
          const pub = await loadPublicLink(String(clientPayload ?? ""));
          if (!pub || !pub.accepting) throw new Error("This job link is no longer taking applications.");
          if (!uploadKeyPattern(pub.req.consultancyId).test(pathname)) throw new Error("Bad file name.");
          const limited = await overLimit();
          if (limited) throw new Error(limited);
          return {
            allowedContentTypes: ["application/pdf", MIME.docx, "application/octet-stream"],
            maximumSizeInBytes: MAX_RESUME_BYTES,
            addRandomSuffix: false,
            allowOverwrite: false,
            validUntil: Date.now() + 10 * 60_000,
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
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_RESUME_BYTES + 64 * 1024) return deny(413, "The file is too large.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const pub = form ? await loadPublicLink(String(form.get("token") ?? "")) : null;
  if (!(file instanceof File) || !pub || !pub.accepting) return deny(400, "This job link is no longer taking applications.");
  if (file.size === 0 || file.size > MAX_RESUME_BYTES) return deny(413, "The file is empty or over 10 MB.");
  const limited = await overLimit();
  if (limited) return deny(429, limited);
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = detectKind(buf); // by the file's first bytes, never its name or declared type
  if (!kind) return deny(400, "Only PDF and Word (.docx) resumes are accepted.");
  const key = `${pub.req.consultancyId}/resumes/${randomUUID()}.${kind}`;
  await getStore().put(key, buf, MIME[kind]);
  return Response.json({ key }, { headers: { "cache-control": "no-store" } });
}
