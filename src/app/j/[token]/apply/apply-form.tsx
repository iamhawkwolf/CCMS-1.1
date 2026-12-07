"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { applyToJob } from "../../actions";

const MAX = 10 * 1024 * 1024;

export function ApplyForm({ token, mode, prefix, consent }: { token: string; mode: "blob" | "server"; prefix: string; consent: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    const file = (form.elements.namedItem("resume") as HTMLInputElement).files?.[0];
    const ext = file && /\.pdf$/i.test(file.name) ? "pdf" : file && /\.docx$/i.test(file.name) ? "docx" : null;
    if (!file || !ext) return setError("Please attach your resume as a PDF or Word (.docx) file.");
    if (file.size === 0 || file.size > MAX) return setError(file.size === 0 ? "That file is empty." : "That file is over 10 MB.");
    try {
      setBusy("Uploading your resume...");
      let key: string;
      if (mode === "blob") {
        key = `${prefix}/${crypto.randomUUID()}.${ext}`;
        await upload(key, file, { access: "private", handleUploadUrl: "/api/j/upload", clientPayload: token, contentType: file.type || "application/octet-stream" });
      } else {
        const up = new FormData();
        up.set("file", file);
        up.set("token", token);
        const res = await fetch("/api/j/upload", { method: "POST", body: up });
        const json = (await res.json().catch(() => ({}))) as { key?: string; error?: string };
        if (!res.ok || !json.key) throw new Error(json.error ?? "The upload failed.");
        key = json.key;
      }
      setBusy("Sending your application...");
      fd.delete("resume");
      fd.set("resumeKey", key);
      fd.set("resumeName", file.name);
      const r = await applyToJob(token, fd);
      if (!r.ok) {
        setError(r.error);
        setBusy(null);
        return;
      }
      router.push(`/j/${token}/done`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setBusy(null);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate={false}>
      {/* Hidden from people; a bot that fills in every field fills this one too. */}
      <div aria-hidden style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label className="field"><span>Full name</span><input className="input" name="name" required minLength={2} maxLength={120} autoComplete="name" /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="field"><span>Phone</span><input className="input" name="phone" type="tel" inputMode="tel" required maxLength={25} autoComplete="tel" /></label>
        <label className="field"><span>Email</span><input className="input" name="email" type="email" required maxLength={160} autoComplete="email" /></label>
      </div>
      <label className="field"><span>Current company</span><input className="input" name="currentCompany" maxLength={120} autoComplete="organization" /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="field"><span>Notice period (days)</span><input className="input" name="noticeDays" type="number" min={0} max={365} inputMode="numeric" /><span className="faint text-xs font-normal">0 if you can join now.</span></label>
        <label className="field"><span>Expected pay (₹ lakh a year)</span><input className="input" name="expectedCtc" inputMode="decimal" placeholder="12.5" /><span className="faint text-xs font-normal">For example 12.5 for ₹12,50,000.</span></label>
      </div>
      <label className="field"><span>Your resume (PDF or Word, up to 10 MB)</span><input className="input" name="resume" type="file" accept=".pdf,.docx" required /></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="consent" value="yes" required className="mt-1" /><span>{consent}</span></label>
      {error && <p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" type="submit" disabled={!!busy}>{busy ?? "Send my application"}</button>
        <span className="faint text-xs" role="status" aria-live="polite">{busy ? "Please keep this page open." : "Only the consultancy sees what you send. It is not shown to the employer until they have spoken to you."}</span>
      </div>
    </form>
  );
}
