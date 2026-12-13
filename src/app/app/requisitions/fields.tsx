import type { RequisitionPriority, RequisitionSource } from "@prisma/client";
import { Field } from "@/components/ui";
import { LOGGABLE_SOURCES, PRIORITIES, PRIORITY_LABEL, SOURCE_LABEL } from "@/lib/requisition/rules";

export interface FieldDefaults {
  title?: string;
  department?: string | null;
  openings?: number;
  source?: RequisitionSource;
  location?: string | null;
  experienceMin?: number | null;
  experienceMax?: number | null;
  skills?: string[];
  budgetMin?: number | null;
  budgetMax?: number | null;
  noticeMaxDays?: number | null;
  deadline?: Date | null;
  priority?: RequisitionPriority;
  notes?: string | null;
}

const v = (n: number | null | undefined): string | number => n ?? "";

/** The role and requirement fields, shared by "Log a requisition" and "Edit details". The client and recruiter are chosen by the page. */
export function RequisitionFields({ d = {}, keepPortalSource = false }: { d?: FieldDefaults; keepPortalSource?: boolean }) {
  const sources = keepPortalSource ? (["PORTAL", ...LOGGABLE_SOURCES] as RequisitionSource[]) : [...LOGGABLE_SOURCES];
  return (
    <>
      <Field label="Role"><input className="input" name="title" required defaultValue={d.title} placeholder="Senior Accountant" /></Field>
      <Field label="Department" hint="Which department of the client the role is in."><input className="input" name="department" defaultValue={d.department ?? ""} placeholder="Finance" maxLength={80} /></Field>
      <Field label="Openings"><input className="input" name="openings" type="number" min={1} max={500} defaultValue={d.openings ?? 1} required /></Field>
      <Field label="How did it come in?">
        <select className="input" name="source" defaultValue={d.source ?? "PHONE"} disabled={keepPortalSource}>
          {sources.map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
        </select>
      </Field>
      <Field label="Priority">
        <select className="input" name="priority" defaultValue={d.priority ?? "NORMAL"}>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select>
      </Field>
      <Field label="Location"><input className="input" name="location" defaultValue={d.location ?? ""} placeholder="Bengaluru, hybrid" /></Field>
      <Field label="Deadline to fill" hint="The date the client wants someone to join by, or the last day to submit profiles."><input className="input" name="deadline" type="date" min={d.deadline ? undefined : new Date().toISOString().slice(0, 10)} defaultValue={d.deadline ? d.deadline.toISOString().slice(0, 10) : ""} /></Field>
      <Field label="Experience, at least (years)"><input className="input" name="experienceMin" type="number" min={0} max={60} defaultValue={v(d.experienceMin)} /></Field>
      <Field label="Experience, at most (years)"><input className="input" name="experienceMax" type="number" min={0} max={60} defaultValue={v(d.experienceMax)} /></Field>
      <Field label="Budget, at least (₹ per year)"><input className="input" name="budgetMin" type="number" min={0} defaultValue={v(d.budgetMin)} /></Field>
      <Field label="Budget, at most (₹ per year)"><input className="input" name="budgetMax" type="number" min={0} defaultValue={v(d.budgetMax)} /></Field>
      <Field label="Longest notice period (days)" hint="Candidates who need longer than this are not a fit."><input className="input" name="noticeMaxDays" type="number" min={0} max={365} defaultValue={v(d.noticeMaxDays)} /></Field>
      <Field label="Key skills" hint="Separate with commas."><input className="input" name="skills" defaultValue={(d.skills ?? []).join(", ")} placeholder="Tally, GST filing, payroll" /></Field>
      <div className="sm:col-span-2">
        <Field label="Notes" hint="What the client said, in your words: who called, what matters, anything unusual.">
          <textarea className="input" name="notes" rows={3} defaultValue={d.notes ?? ""} maxLength={2000} />
        </Field>
      </div>
    </>
  );
}
