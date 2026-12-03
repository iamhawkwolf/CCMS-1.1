"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { LoadingOverlay } from "@/components/loading";
import { registerUploadedResume, type RegisterResult } from "@/app/app/requisitions/actions";
import { registerPoolResume } from "@/app/app/candidates/actions";

const MAX = 10 * 1024 * 1024;

type Row = { name: string; state: "waiting" | "uploading" | "reading" | "done" | "failed"; message?: string };

/**
 * One or many resumes, for one requisition or (requisitionId null) for the candidate pool. Each file goes straight to storage (so it is not held back by the web server's request limit), then the
 * server reads it and queues it for review. Files are handled one after another so a failure never loses the others.
 */
export function ResumeUploader({ requisitionId, mode, prefix }: { requisitionId: string | null; mode: "blob" | "server"; prefix: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);

  const patch = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function run() {
    const files = Array.from(input.current?.files ?? []);
    if (files.length === 0) return;
    setBusy(true);
    let firstId: string | null = null;
    setRows(files.map((f) => ({ name: f.name, state: "waiting" })));
    for (const [i, file] of files.entries()) {
      const ext = /\.pdf$/i.test(file.name) ? "pdf" : /\.docx$/i.test(file.name) ? "docx" : null;
      if (!ext) { patch(i, { state: "failed", message: "Only PDF and Word (.docx) files." }); continue; }
      if (file.size === 0 || file.size > MAX) { patch(i, { state: "failed", message: file.size === 0 ? "The file is empty." : "Over 10 MB." }); continue; }
      try {
        patch(i, { state: "uploading" });
        let key: string;
        if (mode === "blob") {
          key = `${prefix}/${crypto.randomUUID()}.${ext}`;
          await upload(key, file, { access: "private", handleUploadUrl: "/api/resume/upload", clientPayload: requisitionId ?? "pool", contentType: file.type || "application/octet-stream" });
        } else {
          const fd = new FormData();
          fd.set("file", file);
          fd.set("requisitionId", requisitionId ?? "pool");
          const res = await fetch("/api/resume/upload", { method: "POST", body: fd });
          const json = (await res.json().catch(() => ({}))) as { key?: string; error?: string };
          if (!res.ok || !json.key) throw new Error(json.error ?? "Upload failed.");
          key = json.key;
        }
        patch(i, { state: "reading" });
        const r: RegisterResult = requisitionId ? await registerUploadedResume(requisitionId, key, file.name) : await registerPoolResume(key, file.name);
        if (r.ok && !firstId) firstId = r.uploadId;
        patch(i, r.ok ? { state: "done", message: r.note } : { state: "failed", message: r.error });
      } catch (e) {
        patch(i, { state: "failed", message: e instanceof Error ? e.message : "Upload failed." });
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    // Open the first resume that was read, so the form below is filled in. With several files the rest wait in the queue above.
    if (firstId) router.push(requisitionId ? `/app/requisitions/${requisitionId}?upload=${firstId}#submit-profile` : `/app/candidates/resumes?upload=${firstId}`);
    else router.refresh();
  }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="field"><span>Resumes: PDF or Word, up to 10 MB each. Pick several to queue them all.</span><input ref={input} className="input" type="file" accept=".pdf,.docx" multiple disabled={busy} /></label>
        <button type="button" className="btn" onClick={run} disabled={busy}>{busy ? "Working..." : "Upload and read"}</button>
        {busy && <LoadingOverlay label="Reading the resumes" hint="Uploading, then extracting the details." />}
      </div>
      {rows.length > 0 && (
        <ul className="mt-3 grid gap-1 text-sm" aria-live="polite">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-wrap gap-2">
              <span className="min-w-0 truncate">{r.name}</span>
              <span className={r.state === "failed" ? "badge b-red" : r.state === "done" ? "badge b-green" : "badge b-dim"} style={{ textTransform: "none" }}>
                {r.state === "waiting" ? "Waiting" : r.state === "uploading" ? "Uploading" : r.state === "reading" ? "Reading" : r.state === "done" ? "Ready to review" : "Not added"}
              </span>
              {r.message && <span className="faint text-xs">{r.message}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
