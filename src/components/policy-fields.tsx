import type { PolicyField } from "@/lib/hr/policy-templates";
import { Field } from "@/components/ui";

/** The form fields of one policy template, filled with the given values. */
export function PolicyDetailFields({ fields, values }: { fields: readonly PolicyField[]; values: Record<string, string> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) => (
        <Field key={f.key} label={f.label} hint={f.hint}>
          {f.kind === "longtext" ? <textarea className="input" name={f.key} rows={3} maxLength={2000} defaultValue={values[f.key] ?? ""} required={f.required} />
            : <input className="input" name={f.key} inputMode={f.kind === "number" ? "decimal" : undefined} maxLength={300} defaultValue={values[f.key] ?? ""} required={f.required} />}
        </Field>
      ))}
    </div>
  );
}
