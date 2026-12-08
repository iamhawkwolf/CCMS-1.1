import type { Metadata } from "next";
import { PausedCard } from "@/components/paused-card";
import { consultancyPaused } from "@/lib/owner/paused";
import { db } from "@/lib/db";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { isoDate } from "@/lib/hr/dates";
import { WEEKDAY } from "@/lib/hr/leave";
import { lookupLeaveLink } from "@/lib/hr/leave-service";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { BrandMark } from "@/components/brand-mark";
import { Field, fmtDate } from "@/components/ui";
import { requestLeaveAction, withdrawLeaveAction } from "../actions";

export const metadata: Metadata = { title: "Your leave", robots: { index: false, follow: false } };

const WHY = { expired: "This link has expired.", withdrawn: "This link is no longer active.", invalid: "This link is not valid." } as const;
const LABEL: Record<string, string> = { PENDING: "Waiting", APPROVED: "Approved", REJECTED: "Not approved", CANCELLED: "Cancelled" };
const CLASS: Record<string, string> = { PENDING: "b-blue", APPROVED: "b-green", REJECTED: "b-red", CANCELLED: "b-dim" };

// Public, no sign-in. The link is the key (unguessable, stored hashed, expires). It shows only this person's own balance
// and requests: no pay, no ID numbers, nothing about colleagues.
export default async function MyLeave({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await lookupLeaveLink(db, token);
  if (found.ok && (await consultancyPaused(found.consultancy.id))) return <PausedCard />;
  if (!found.ok) {
    return (
      <main className="mx-auto my-12 max-w-xl p-4">
        <div className="glass p-8 text-center"><h1 className="h-display">{WHY[found.reason]}</h1><p className="dim mt-3">Please ask your HR contact for a new link.</p></div>
      </main>
    );
  }
  const accent = safeBrandColor(found.consultancy.brandColor);
  const today = istToday(new Date());
  return (
    <main className="mx-auto my-8 max-w-2xl p-4">
      <div className="glass p-6 sm:p-8" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-3 flex items-center gap-3"><BrandMark src={logoSrc(found.consultancy)} name={found.consultancy.name} size={36} /></div>
        <p className="eyebrow">{found.consultancy.name} for {found.clientName}</p>
        <h1 className="h-display mt-1">Hello {found.firstName}, your leave</h1>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {found.balances.length === 0 ? <p className="faint text-sm">No leave types are set up yet.</p> : found.balances.map((b) => (
            <div key={b.typeId} className="glass-flat p-3"><div className="num text-3xl leading-none">{b.balance}</div><div className="dim mt-1 text-sm">{b.name}</div>{b.pending ? <div className="faint text-xs">{b.pending} waiting</div> : null}</div>
          ))}
        </div>

        <h2 className="h-section mt-6 mb-2">Ask for leave</h2>
        <ActionForm action={requestLeaveAction.bind(null, token)} submit="Send request" resetOnOk>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type of leave"><select className="input" name="leaveTypeId" required>{found.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <Field label="Reason (optional)"><input className="input" name="reason" maxLength={300} /></Field>
            <Field label="First day"><input className="input" type="date" name="from" required defaultValue={isoDate(today)} /></Field>
            <Field label="Last day" hint="Leave empty for one day"><input className="input" type="date" name="to" /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="half" /> Half day</label>
          <p className="faint text-xs">Weekly offs ({found.weekOffs.map((n) => WEEKDAY[n]).join(", ")}) and holidays are not counted.</p>
        </ActionForm>

        <h2 className="h-section mt-6 mb-2">Your requests</h2>
        {found.requests.length === 0 ? <p className="faint text-sm">Nothing yet.</p> : (
          <ul className="grid gap-2">
            {found.requests.map((r) => (
              <li key={r.id} className="glass-flat flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div><strong>{r.typeName}</strong> <span className="faint">{isoDate(r.fromDate) === isoDate(r.toDate) ? fmtDate(r.fromDate) : `${fmtDate(r.fromDate)} to ${fmtDate(r.toDate)}`}{r.half ? " (half day)" : ""} · {r.days} day{r.days === 1 ? "" : "s"}</span>{r.decisionNote && <div className="faint text-xs">{r.decisionNote}</div>}</div>
                <div className="flex items-center gap-2"><span className={`badge ${CLASS[r.status] ?? "b-dim"}`}>{LABEL[r.status] ?? r.status}</span>{r.status === "PENDING" && <form action={withdrawLeaveAction.bind(null, token, r.id)}><button className="faint text-xs underline" type="submit">Withdraw</button></form>}</div>
              </li>
            ))}
          </ul>
        )}
        <p className="faint mt-5 text-xs">This link works until {fmtDate(found.expiresAt)}. Please do not share it: anyone with it can ask for leave in your name.</p>
      </div>
    </main>
  );
}
