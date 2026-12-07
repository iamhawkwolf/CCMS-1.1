import Link from "next/link";
import { Badge, Card, Field, fmtDate } from "@/components/ui";
import { CopyButton } from "@/components/copy-button";
import { DEFAULT_FIELDS, JOB_FIELDS, type JobField } from "@/lib/joblink/rules";
import type { ApplicationRow, LinkSummary } from "@/lib/services/job-link";
import { changeJobLink, makeJobLink, regenerateLink, sendLink, turnOffLink } from "./job-link-actions";

const when = (d: Date): string => d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

const APP_STATE: Record<ApplicationRow["state"], { label: string; tone: "blue" | "green" | "dim" | "red" }> = {
  waiting: { label: "Waiting for your review", tone: "blue" },
  submitted: { label: "Submitted to client", tone: "green" },
  held: { label: "Held: do-not-submit", tone: "red" },
  closed: { label: "Discarded", tone: "dim" },
};

/** The fields and expiry boxes, shared by "make" and "change". */
function Choices({ fields, showClient, days }: { fields: readonly JobField[]; showClient: boolean; days: string }) {
  return (
    <div className="grid gap-3">
      <fieldset className="grid gap-1 text-sm">
        <legend className="mb-1 font-medium">What the page shows</legend>
        {JOB_FIELDS.map((f) => (
          <label key={f.key} className="flex items-start gap-2">
            <input type="checkbox" name="field" value={f.key} defaultChecked={fields.includes(f.key)} disabled={f.key === "role"} />
            <span>{f.label}{f.hint && <span className="faint block text-xs">{f.hint}</span>}</span>
          </label>
        ))}
        {/* A disabled checkbox is not sent, and the role is always shown anyway. */}
        <p className="faint text-xs">Phone numbers, emails and web links are always hidden, whatever you tick.</p>
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="showClient" value="yes" defaultChecked={showClient} />
        <span>Show the client&apos;s name<span className="faint block text-xs">Off by default: the name is taken out of the title and the description too.</span></span>
      </label>
      <Field label="Expires after (days)" hint="Leave empty for no expiry. Up to 180 days.">
        <input className="input !w-32" name="days" type="number" min={1} max={180} defaultValue={days} />
      </Field>
    </div>
  );
}

export function JobLinkPanel({ requisitionId, open, links, applications, canSend, baseKnown }: { requisitionId: string; open: boolean; links: LinkSummary[]; applications: ApplicationRow[]; canSend: boolean; baseKnown: boolean }) {
  const current = links.find((l) => l.state !== "off");
  const older = links.filter((l) => l !== current);
  const daysLeft = current?.expiresAt ? String(Math.max(1, Math.ceil((current.expiresAt.getTime() - Date.now()) / 86_400_000))) : "";

  return (
    <Card>
      <h2 id="job-link" className="h-section mb-1">Job link</h2>
      <p className="dim mb-3 text-sm">A public page for this role with an Apply button, for candidates you have not met yet. Copy the link to post it anywhere, or send it from here. Applications land in &ldquo;Resumes waiting for review&rdquo;: nothing reaches the client until you submit it.</p>

      {!current && (
        open ? (
          <form action={makeJobLink.bind(null, requisitionId)} className="grid gap-3">
            <Choices fields={DEFAULT_FIELDS} showClient={false} days="30" />
            <div><button className="btn btn-primary btn-sm" type="submit">Make a job link</button></div>
          </form>
        ) : <p className="faint text-sm">Only an open requisition can have a job link.</p>
      )}

      {current && (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={current.state === "live" ? "green" : "red"}>{current.state === "live" ? "On" : "Expired"}</Badge>
            <span className="faint text-xs">Made {fmtDate(current.createdAt)}{current.expiresAt ? ` · ${current.state === "live" ? "expires" : "expired"} ${fmtDate(current.expiresAt)}` : " · no expiry"}</span>
          </div>
          {current.state === "live" && (current.url ? <CopyButton text={current.url} /> : <p className="faint text-sm">{baseKnown ? "The address cannot be shown any more (the server's secret key changed). Make a new link." : "APP_URL is not set, so the address cannot be shown. Set it in the server settings."}</p>)}
          <p className="text-sm"><span className="font-medium">{current.views}</span> view{current.views === 1 ? "" : "s"}{current.lastViewedAt ? ` (last ${when(current.lastViewedAt)})` : ""} · <span className="font-medium">{current.applications}</span> application{current.applications === 1 ? "" : "s"}</p>

          {current.state === "live" && canSend && (
            <form action={sendLink.bind(null, requisitionId, current.id)} className="grid gap-2 rounded-lg border p-3" style={{ borderColor: "var(--line)" }}>
              <h3 className="text-sm font-medium">Send it to someone</h3>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="WhatsApp number"><input className="input !w-48" name="phone" inputMode="tel" placeholder="98765 43210" autoComplete="off" /></Field>
                <Field label="Email address"><input className="input !w-56" name="email" type="email" autoComplete="off" /></Field>
                <button className="btn btn-sm" type="submit">Send</button>
              </div>
              <p className="faint text-xs">Fill in one or both. WhatsApp goes out between 9:00 and 20:00 India time, and only if WhatsApp is on for this client. Only send it to people who expect to hear from you.</p>
            </form>
          )}

          <details>
            <summary className="cursor-pointer text-sm font-medium">What the page shows and when it expires</summary>
            <form action={changeJobLink.bind(null, requisitionId, current.id)} className="mt-3 grid gap-3">
              <Choices fields={current.fields} showClient={current.showClient} days={daysLeft} />
              <div><button className="btn btn-sm" type="submit">Save</button> <span className="faint ml-2 text-xs">The address stays the same.</span></div>
            </form>
          </details>

          <div className="flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: "var(--line)" }}>
            {open && <form action={regenerateLink.bind(null, requisitionId)}><button className="btn btn-sm" type="submit">Make a new link</button></form>}
            <form action={turnOffLink.bind(null, requisitionId, current.id)}><button className="btn btn-sm btn-danger" type="submit">Turn off</button></form>
            <span className="faint self-center text-xs">A new link stops the old one working at once.</span>
          </div>
        </div>
      )}

      {!current && open && older.length > 0 && <p className="faint mt-3 text-xs">The earlier link was turned off.</p>}
      {older.length > 0 && (
        <ul className="faint mt-3 grid gap-1 text-xs">
          {older.map((l) => <li key={l.id}>Earlier link from {fmtDate(l.createdAt)}: {l.state === "expired" ? "expired" : "off"}, {l.views} view{l.views === 1 ? "" : "s"}, {l.applications} application{l.applications === 1 ? "" : "s"}</li>)}
        </ul>
      )}

      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
        <h3 className="mb-2 text-sm font-medium">Applications through the job link ({applications.length})</h3>
        {applications.length === 0 ? <p className="faint text-sm">Nobody has applied through a link yet.</p> : (
          <ul className="grid gap-2">
            {applications.map((a) => (
              <li key={a.id} className="glass-flat flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div className="min-w-0">
                  <div className="font-semibold">{a.candidateId ? <Link href={`/app/candidates/${a.candidateId}`} className="hover:underline">{a.name}</Link> : a.name}</div>
                  <div className="faint text-xs">{[a.phone, a.email, a.currentCompany, a.noticeDays !== null ? `${a.noticeDays}d notice` : null, a.expectedCtc ? `expects ₹${a.expectedCtc.toLocaleString("en-IN")}` : null].filter(Boolean).join(" · ")}</div>
                  <div className="faint text-xs">Source: Job link · applied {when(a.createdAt)} · consent given {when(a.consentAt)}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={APP_STATE[a.state].tone}>{APP_STATE[a.state].label}</Badge>
                  {a.state === "waiting" && a.uploadId && <Link className="btn btn-sm btn-primary" href={`/app/requisitions/${requisitionId}?upload=${a.uploadId}`}>Review</Link>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
