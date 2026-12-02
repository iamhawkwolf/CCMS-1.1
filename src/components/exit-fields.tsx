import { EXIT_KIND_LABEL, EXIT_KINDS, REASONS } from "@/lib/hr/exit";
import { isoDate } from "@/lib/hr/dates";
import { Field } from "@/components/ui";

export function ExitFields({ today, v }: { today: string; v?: { kind: string; noticeGivenOn: Date; lastWorkingOn: Date; noticeDays: number; reason: string; reasonCategory: string | null } }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What happened"><select className="input" name="kind" defaultValue={v?.kind ?? "RESIGNATION"}>{EXIT_KINDS.map((k) => <option key={k} value={k}>{EXIT_KIND_LABEL[k]}</option>)}</select></Field>
        <Field label="Notice given on"><input className="input" type="date" name="noticeGivenOn" required defaultValue={v ? isoDate(v.noticeGivenOn) : today} /></Field>
        <Field label="Notice period (days)" hint="Blank uses the person's own"><input className="input" name="noticeDays" inputMode="numeric" defaultValue={v ? String(v.noticeDays) : ""} /></Field>
        <Field label="Last working day" hint="Blank counts the notice period from the notice date"><input className="input" type="date" name="lastWorkingOn" defaultValue={v ? isoDate(v.lastWorkingOn) : ""} /></Field>
      </div>
      <Field label="Reason group"><select className="input" name="reasonCategory" defaultValue={v?.reasonCategory ?? ""}><option value="">Not decided</option>
        <optgroup label="Their choice">{REASONS.voluntary.map((r) => <option key={r}>{r}</option>)}</optgroup>
        <optgroup label="Not their choice">{REASONS.involuntary.map((r) => <option key={r}>{r}</option>)}</optgroup>
        <optgroup label="Other">{REASONS.other.map((r) => <option key={r}>{r}</option>)}</optgroup></select></Field>
      <Field label="Reason, in words"><input className="input" name="reason" required maxLength={400} defaultValue={v?.reason ?? ""} /></Field>
    </>
  );
}
