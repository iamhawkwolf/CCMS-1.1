import { ActionForm, type FormAction } from "@/components/action-form";
import { Field } from "@/components/ui";
import { CATEGORIES, CATEGORY_LABEL, FILE_TYPES_HELP, type VaultCat } from "@/lib/vault/rules";

/** Upload a document into a client's folder, or into one employee's folder when `employeeId` is fixed. */
export function VaultUpload({ action, employees, defaultCategory = "CONTRACT", fixedEmployee = false }: { action: FormAction; employees?: { id: string; name: string }[]; defaultCategory?: VaultCat; fixedEmployee?: boolean }) {
  return (
    <ActionForm action={action} submit="Upload" resetOnOk encType="multipart/form-data">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="File" hint={FILE_TYPES_HELP}><input className="input" type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg,.docx,.doc,.xlsx,.xls,.csv" /></Field>
        <Field label="Title" hint="Leave blank to use the file name"><input className="input" name="title" maxLength={150} /></Field>
        <Field label="Category"><select className="input" name="category" defaultValue={defaultCategory}>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></Field>
        <Field label="Expires on" hint="Contracts, licences, registrations: you get reminders"><input className="input" type="date" name="expiresOn" /></Field>
        {!fixedEmployee && employees && employees.length > 0 && (
          <Field label="For employee" hint="Leave as the company for company-level documents"><select className="input" name="employeeId" defaultValue=""><option value="">The company (not one person)</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
        )}
        <Field label="Month" hint="Only for monthly files such as attendance, like 2026-11"><input className="input" name="period" placeholder="2026-11" /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="clientVisible" /> Show to the client in their portal (not for ID, education, bank or background papers)</label>
    </ActionForm>
  );
}
