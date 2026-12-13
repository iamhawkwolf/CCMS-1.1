import type { Interview, InterviewFeedback, InterviewSlot } from "@prisma/client";
import { RememberForm } from "@/components/remember-form";
import { Badge, Field } from "@/components/ui";
import { InterviewDetailsFields, SlotFields } from "@/components/interview-fields";
import { MODE_LABEL, RECOMMENDATIONS, STATUS_LABEL, fmtIst, isOpen, type Mode } from "@/lib/interview/rules";
import { REJECTION_REASONS } from "@/lib/requisition/review";
import { cancelAction, noShowAction, offerSlotsAction, rescheduleAction, scheduleInterviewAction, sendLinkAction, staffFeedbackAction } from "../interviews/actions";

export type InterviewWithBits = Interview & { slots: InterviewSlot[]; feedbacks: InterviewFeedback[] };

const tone = (s: Interview["status"]) => (s === "SCHEDULED" ? "blue" : s === "COMPLETED" ? "green" : s === "AWAITING_SLOT" ? "blue" : "dim") as "blue" | "green" | "dim";

/** Everything about a candidate's interviews: the rounds so far, and the forms to arrange, move, cancel and record feedback. */
export function InterviewPanel({ requisitionId, profileId, stage, interviews, canArrange, bookingLink, now }: { requisitionId: string; profileId: string; stage: string; interviews: InterviewWithBits[]; canArrange: boolean; bookingLink: (id: string) => string | null; now: Date }) {
  const canAdd = canArrange && (stage === "SUBMITTED" || stage === "SHORTLISTED" || stage === "INTERVIEW_SCHEDULED") && !interviews.some((i) => i.status === "AWAITING_SLOT");
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-xs font-medium">Interviews ({interviews.length})</summary>
      <div className="mt-2 grid gap-3">
        {interviews.map((i) => {
          const held = i.status === "SCHEDULED" && i.scheduledAt !== null && i.scheduledAt <= now;
          const link = i.status === "AWAITING_SLOT" ? bookingLink(i.id) : null;
          return (
            <div key={i.id} className="rounded-lg border p-3 text-sm" style={{ borderColor: "var(--line)" }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">Round {i.round}{i.roundName ? `: ${i.roundName}` : ""}</span>
                <Badge tone={tone(i.status)}>{STATUS_LABEL[i.status]}</Badge>
              </div>
              <p className="dim text-xs">{i.scheduledAt ? fmtIst(i.scheduledAt) : `${i.slots.filter((s) => !s.takenAt).length} time(s) offered`} · {i.durationMins} min · {i.mode ? MODE_LABEL[i.mode as Mode] : ""}{i.rescheduleCount && i.status !== "CANCELLED" ? ` · moved ${i.rescheduleCount}x` : ""}</p>
              {i.status === "CANCELLED" && i.cancelReason && <p className="dim text-xs">Cancelled: {i.cancelReason}</p>}
              {link && <code className="dim mt-1 block break-all text-xs">{link}</code>}
              {i.feedbacks.map((f) => <p key={f.id} className="mt-1 text-xs"><Badge tone="dim">{f.side === "CLIENT" ? "Client" : "Staff"}</Badge> {f.authorName}: {f.rating}/5, {RECOMMENDATIONS.find((r) => r.key === f.recommendation)?.label ?? f.recommendation}{f.strengths ? `. Strengths: ${f.strengths}` : ""}{f.concerns ? `. Concerns: ${f.concerns}` : ""}</p>)}
              {canArrange && isOpen(i.status) && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {i.status === "AWAITING_SLOT" && <form action={sendLinkAction.bind(null, requisitionId, i.id)}><button className="btn btn-sm" type="submit">Send the booking link to the candidate</button></form>}
                  {held && <form action={noShowAction.bind(null, requisitionId, i.id, "candidate")}><button className="btn btn-sm" type="submit">Candidate did not come</button></form>}
                  {held && <form action={noShowAction.bind(null, requisitionId, i.id, "panel")}><button className="btn btn-sm" type="submit">Panel did not come</button></form>}
                </div>
              )}
              {canArrange && i.status === "SCHEDULED" && (
                <form action={rescheduleAction.bind(null, requisitionId, i.id)} className="mt-2 flex flex-wrap items-end gap-2">
                  <Field label="Move to"><input className="input !w-52" type="datetime-local" name="scheduledAt" required /></Field>
                  <Field label="Why"><input className="input !w-44" name="reason" required minLength={3} maxLength={300} /></Field>
                  <button className="btn btn-sm" type="submit">Reschedule</button>
                </form>
              )}
              {canArrange && isOpen(i.status) && (
                <form action={cancelAction.bind(null, requisitionId, i.id)} className="mt-2 flex flex-wrap items-end gap-2">
                  <Field label="Reason to cancel"><input className="input !w-56" name="reason" required minLength={3} maxLength={300} /></Field>
                  <button className="btn btn-sm btn-danger" type="submit">Cancel the interview</button>
                </form>
              )}
              {canArrange && (i.status === "COMPLETED" || held) && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs font-medium">Record feedback</summary>
                  <form action={staffFeedbackAction.bind(null, requisitionId, i.id)} className="mt-2 grid gap-2 sm:grid-cols-2">
                    <Field label="Rating (1 to 5)"><input className="input" name="rating" type="number" min={1} max={5} required /></Field>
                    <Field label="Recommendation"><select className="input" name="recommendation" defaultValue="">{<option value="" disabled>Choose</option>}{RECOMMENDATIONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></Field>
                    <Field label="Strengths"><input className="input" name="strengths" maxLength={1000} /></Field>
                    <Field label="Concerns"><input className="input" name="concerns" maxLength={1000} /></Field>
                    <Field label="If not proceeding: reason"><select className="input" name="reason" defaultValue=""><option value="">-</option>{REJECTION_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></Field>
                    <div className="flex items-end"><button className="btn btn-sm btn-primary" type="submit">Save feedback</button></div>
                  </form>
                </details>
              )}
            </div>
          );
        })}

        {canAdd && (
          <>
            <details className="rounded-lg border p-3" style={{ borderColor: "var(--line)" }}>
              <summary className="cursor-pointer text-sm font-medium">Schedule a round at a set time</summary>
              <RememberForm id={`schedule-${profileId}`} action={scheduleInterviewAction.bind(null, requisitionId, profileId)} className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Date and time (India time)"><input className="input" type="datetime-local" name="scheduledAt" required /></Field>
                <InterviewDetailsFields />
                <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="send" value="yes" /> Also tell the candidate and the panel now by email and WhatsApp (leave unticked to save the slot only)</label>
                <div className="sm:col-span-2"><button className="btn btn-sm btn-primary" type="submit">Schedule</button></div>
              </RememberForm>
            </details>
            <details className="rounded-lg border p-3" style={{ borderColor: "var(--line)" }}>
              <summary className="cursor-pointer text-sm font-medium">Offer times and let the candidate pick</summary>
              <RememberForm id={`slots-${profileId}`} action={offerSlotsAction.bind(null, requisitionId, profileId)} className="mt-3 grid gap-3 sm:grid-cols-2">
                <SlotFields />
                <InterviewDetailsFields />
                <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="send" value="yes" defaultChecked /> Send the booking link to the candidate now</label>
                <div className="sm:col-span-2"><button className="btn btn-sm btn-primary" type="submit">Offer these times</button></div>
              </RememberForm>
            </details>
          </>
        )}
      </div>
    </details>
  );
}
