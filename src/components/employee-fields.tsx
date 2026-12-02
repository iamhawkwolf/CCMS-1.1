import { Field } from "@/components/ui";
import { GENDERS, type EmployeeData } from "@/lib/hr/employee";
import { isoDate } from "@/lib/hr/dates";

const d = (v: Date | null | undefined): string => (v ? isoDate(v) : "");

/** The employee form boxes, shared by "Add employee" and "Edit". */
export function EmployeeFields({ v, withSalary = false, withJob = true }: { v?: Partial<EmployeeData>; withSalary?: boolean; withJob?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Full name"><input className="input" name="name" required defaultValue={v?.name ?? ""} /></Field>
      <Field label="Employee code" hint="Optional. Must be unique at the client."><input className="input" name="empCode" defaultValue={v?.empCode ?? ""} /></Field>
      <Field label="Email"><input className="input" name="email" type="email" defaultValue={v?.email ?? ""} /></Field>
      <Field label="Mobile (WhatsApp)"><input className="input" name="phone" defaultValue={v?.phone ?? ""} placeholder="98450 12345" /></Field>
      {withJob && <Field label="Designation"><input className="input" name="designation" defaultValue={v?.designation ?? ""} /></Field>}
      {withJob && <Field label="Department"><input className="input" name="department" defaultValue={v?.department ?? ""} /></Field>}
      <Field label="Work location"><input className="input" name="location" defaultValue={v?.location ?? ""} /></Field>
      <Field label="Date of joining"><input className="input" name="joinedOn" type="date" defaultValue={d(v?.joinedOn)} /></Field>
      <Field label="Date of birth"><input className="input" name="dateOfBirth" type="date" defaultValue={d(v?.dateOfBirth)} /></Field>
      <Field label="Gender">
        <select className="input" name="gender" defaultValue={v?.gender ?? ""}><option value="">Not stated</option>{GENDERS.map((g) => <option key={g}>{g}</option>)}</select>
      </Field>
      <Field label="Notice period (days)"><input className="input" name="noticeDays" inputMode="numeric" defaultValue={v?.noticeDays ?? ""} placeholder="30" /></Field>
      <Field label="Probation ends on"><input className="input" name="probationEndsOn" type="date" defaultValue={d(v?.probationEndsOn)} /></Field>
      <Field label="Address"><textarea className="input" name="address" rows={2} defaultValue={v?.address ?? ""} /></Field>
      <div className="grid gap-3">
        <Field label="Emergency contact"><input className="input" name="emergencyName" defaultValue={v?.emergencyName ?? ""} /></Field>
        <Field label="Emergency phone"><input className="input" name="emergencyPhone" defaultValue={v?.emergencyPhone ?? ""} /></Field>
      </div>
      {withSalary && <Field label="Annual CTC (₹)" hint="Only admins see and set pay."><input className="input" name="annualCtc" inputMode="numeric" placeholder="600000" /></Field>}
    </div>
  );
}
