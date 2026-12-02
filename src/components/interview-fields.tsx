import { Field } from "@/components/ui";
import { MODES, MODE_LABEL } from "@/lib/interview/rules";

/** How the interview will happen. Used by the consultant's forms and the client's "offer times" form. */
export function InterviewDetailsFields() {
  return (
    <>
      <Field label="How"><select className="input" name="mode" defaultValue="VIDEO">{MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}</select></Field>
      <Field label="Length (minutes)"><input className="input" name="durationMins" type="number" min={15} max={480} defaultValue={45} /></Field>
      <Field label="Video link" hint="Needed for a video call. Must start with https://"><input className="input" name="meetingLink" type="url" placeholder="https://meet.google.com/..." /></Field>
      <Field label="Place" hint="Needed for an in-person interview."><input className="input" name="location" maxLength={200} /></Field>
      <Field label="Round name (optional)"><input className="input" name="roundName" maxLength={60} placeholder="Technical, HR, final" /></Field>
      <Field label="Panel (optional)" hint="One per line: Name <email>. They get the invitation and reminders."><textarea className="input" name="panel" rows={2} maxLength={2000} /></Field>
    </>
  );
}

export function SlotFields({ count = 4 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Field key={i} label={`Time ${i + 1}${i === 0 ? "" : " (optional)"}`}><input className="input" name={`slot${i + 1}`} type="datetime-local" required={i === 0} /></Field>
      ))}
    </>
  );
}
