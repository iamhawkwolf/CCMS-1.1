import { Field } from "@/components/ui";

export interface CandidateDefaults {
  name?: string;
  phone?: string | null;
  email?: string | null;
  currentCompany?: string | null;
  location?: string | null;
  experienceYears?: number | string | null;
  currentCtc?: number | null;
  expectedCtc?: number | null;
  noticeDays?: number | null;
  skills?: string[];
  tags?: string[];
}

const v = (n: number | string | null | undefined): string | number => n ?? "";

/** The details of a person, shared by "Add candidate" and "Edit details". */
export function CandidateFields({ d = {}, withTags = false }: { d?: CandidateDefaults; withTags?: boolean }) {
  return (
    <>
      <Field label="Name"><input className="input" name="name" required defaultValue={d.name} /></Field>
      <Field label="Current company"><input className="input" name="currentCompany" defaultValue={d.currentCompany ?? ""} /></Field>
      <Field label="Phone" hint="Phone or email is needed (at least one). Used to spot the same person submitted twice."><input className="input" name="phone" inputMode="tel" defaultValue={d.phone ?? ""} /></Field>
      <Field label="Email"><input className="input" name="email" type="email" defaultValue={d.email ?? ""} /></Field>
      <Field label="Location"><input className="input" name="location" defaultValue={d.location ?? ""} placeholder="Bengaluru" /></Field>
      <Field label="Experience (years)"><input className="input" name="experienceYears" type="number" step="0.5" min={0} max={60} defaultValue={v(d.experienceYears)} /></Field>
      <Field label="Current CTC (₹ per year)"><input className="input" name="currentCtc" type="number" min={0} defaultValue={v(d.currentCtc)} /></Field>
      <Field label="Expected CTC (₹ per year)"><input className="input" name="expectedCtc" type="number" min={0} defaultValue={v(d.expectedCtc)} /></Field>
      <Field label="Notice period (days)"><input className="input" name="noticeDays" type="number" min={0} max={365} defaultValue={v(d.noticeDays)} /></Field>
      <Field label="Skills" hint="Separate with commas."><input className="input" name="skills" defaultValue={(d.skills ?? []).join(", ")} placeholder="Tally, GST filing, payroll" /></Field>
      {withTags && <Field label="Tags" hint="Your own labels, separated by commas."><input className="input" name="tags" defaultValue={(d.tags ?? []).join(", ")} placeholder="payroll, bengaluru-only" /></Field>}
    </>
  );
}
