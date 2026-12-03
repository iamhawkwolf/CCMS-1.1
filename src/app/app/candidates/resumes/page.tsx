import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { ResumeUploader } from "@/components/resume-uploader";
import { Badge, Card, ErrorLine, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { discardPoolResume, rereadPoolResume, savePoolResume } from "../actions";

export const metadata: Metadata = { title: "Upload resumes" };

/** T39: add people to the pool straight from their resumes, without a requisition. */
export default async function PoolResumesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireCan("candidates.manage");
  const sp = await searchParams;
  const queue = await db.resumeUpload.findMany({ where: { consultancyId: ctx.consultancyId, requisitionId: null }, orderBy: { createdAt: "asc" }, take: 100 });
  const draft = (sp.upload ? queue.find((q) => q.id === sp.upload) : undefined) ?? null;

  const ex = (draft?.extracted ?? {}) as Record<string, unknown>;
  const dv = (k: string): string | number => (typeof ex[k] === "string" || typeof ex[k] === "number" ? (ex[k] as string | number) : "");
  const list = (k: string): string[] => (Array.isArray(ex[k]) ? (ex[k] as unknown[]).filter((x): x is string => typeof x === "string") : []);
  const unsure = new Set<string>(((draft?.confidence ?? {}) as { unsure?: string[] }).unsure ?? []);
  const chk = (field: string): string | undefined => (unsure.has(field) ? "Check this: the reader was unsure." : undefined);
  const nameOf = (q: (typeof queue)[number]): string => {
    const n = (q.extracted as Record<string, unknown> | null)?.name;
    return typeof n === "string" && n ? n : q.fileName;
  };

  return (
    <>
      <PageHeader eyebrow="Candidates" title="Upload resumes" back="/app/candidates" />
      {sp.error && <ErrorLine>{sp.error}</ErrorLine>}
      {sp.notice && <div className="mb-4"><Notice>{sp.notice}</Notice></div>}

      <div className="grid gap-5">
        <Card>
          <h2 className="h-section mb-1">Add people from their resumes</h2>
          <p className="dim mb-4 text-sm">Upload a PDF or Word resume. The details are read for you, you check them, and the person joins the pool with the original file attached. Nothing is sent to any client. If their phone or email is already in the pool, that record is updated instead of a second one being made.</p>
          <div className="rounded-lg border border-dashed p-3">
            <ResumeUploader requisitionId={null} mode={process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "server"} prefix={`${ctx.consultancyId}/resumes`} />
          </div>
        </Card>

        {queue.length > 0 && (
          <Card>
            <h2 className="h-section mb-1">Read and waiting for you ({queue.length})</h2>
            <p className="dim mb-3 text-sm">Open one, check the details, then add it to the pool. Resumes nobody finishes are deleted after 30 days.</p>
            <ul className="grid gap-2">
              {queue.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <Link href={`/app/candidates/resumes?upload=${q.id}`} className={draft?.id === q.id ? "font-semibold" : "hover:underline"}>{nameOf(q)}</Link>
                  <span className="flex items-center gap-2"><span className="faint text-xs">{q.fileName} · {fmtDate(q.createdAt)}</span>{draft?.id === q.id && <Badge tone="blue">Open</Badge>}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {draft && (
          <Card>
            <h2 className="h-section mb-1">Check the details</h2>
            <div className="mb-4"><Notice>Read from {draft.fileName}{(draft.confidence as { scanned?: boolean } | null)?.scanned ? ". It looks like a scan and no text could be read: fill the details in by hand, the file is still attached." : draft.ocr ? ". It was a scan, read by the scan reader." : "."} Check every field below: these are guesses.{unsure.size ? " Fields marked \"check this\" were the weakest." : ""}</Notice></div>
            <form key={draft.id} action={savePoolResume.bind(null, draft.id)} className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" hint={chk("name")}><input className="input" name="name" required defaultValue={dv("name")} /></Field>
              <Field label="Current company" hint={chk("currentCompany")}><input className="input" name="currentCompany" defaultValue={dv("currentCompany")} /></Field>
              <Field label="Phone" hint={chk("phone") ?? "Used to spot the same person twice."}><input className="input" name="phone" inputMode="tel" defaultValue={dv("phone")} /></Field>
              <Field label="Email" hint={chk("email")}><input className="input" name="email" type="email" defaultValue={dv("email")} /></Field>
              <Field label="Location"><input className="input" name="location" defaultValue={dv("location")} /></Field>
              <Field label="Skills" hint="Separate with commas."><input className="input" name="skills" defaultValue={list("skills").join(", ")} /></Field>
              <Field label="Experience (years)" hint={chk("experienceYears")}><input className="input" name="experienceYears" type="number" step="0.5" min={0} max={60} defaultValue={dv("experienceYears")} /></Field>
              <Field label="Notice period (days)"><input className="input" name="noticeDays" type="number" min={0} max={365} defaultValue={dv("noticeDays")} /></Field>
              <Field label="Current CTC (₹ per year)"><input className="input" name="currentCtc" type="number" min={0} defaultValue={dv("currentCtc")} /></Field>
              <Field label="Expected CTC (₹ per year)"><input className="input" name="expectedCtc" type="number" min={0} defaultValue={dv("expectedCtc")} /></Field>
              <Field label="Education" hint="One per line."><textarea className="input" name="education" rows={3} defaultValue={list("education").join("\n")} /></Field>
              <Field label="Previous employers" hint="One per line."><textarea className="input" name="employers" rows={3} defaultValue={list("employers").join("\n")} /></Field>
              <Field label="Current role"><input className="input" name="currentTitle" defaultValue={dv("currentTitle")} /></Field>
              <Field label="Languages" hint="Separate with commas."><input className="input" name="languages" defaultValue={list("languages").join(", ")} /></Field>
              <div className="sm:col-span-2"><Field label="Work history" hint="One job per line, with its dates. Kept on the candidate; never shown to a client."><textarea className="input" name="workHistory" rows={Math.min(8, Math.max(4, list("experience").length + 1))} defaultValue={list("experience").join("\n")} /></Field></div>
              <Field label="Certifications" hint="One per line."><textarea className="input" name="certifications" rows={4} defaultValue={list("certifications").join("\n")} /></Field>
              <Field label="Summary"><textarea className="input" name="summary" rows={4} defaultValue={dv("summary")} /></Field>
              <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
                <button className="btn btn-primary" type="submit">Add to the pool</button>
                <span className="faint text-xs">You record their consent on the next page.</span>
              </div>
            </form>
            <div className="mt-3 flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: "var(--line)" }}>
              <form action={rereadPoolResume.bind(null, draft.id)}><button className="btn btn-sm" type="submit">Read the file again</button></form>
              <form action={discardPoolResume.bind(null, draft.id)}><button className="btn btn-sm btn-danger" type="submit">Discard this resume</button></form>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
