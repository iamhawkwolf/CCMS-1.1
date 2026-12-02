"use client";
import { useActionState } from "react";
import type { DocFormState } from "@/app/app/documents/actions";
import type { FormField } from "@/lib/docs/service";

export function DocumentForm({ action, fields, autoNote }: { action: (s: DocFormState, f: FormData) => Promise<DocFormState>; fields: FormField[]; autoNote: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const e = state?.errors ?? {};
  return (
    <form action={formAction} className="grid gap-4">
      <p className="dim text-sm">{autoNote}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const name = `f:${f.path}`;
          const value = state?.values?.[f.path] ?? f.value;
          const label = <span>{f.label}{f.required ? "" : <span className="faint font-normal"> (optional)</span>}</span>;
          const err = e[f.path];
          const common = { id: name, name, defaultValue: value, required: f.required, "aria-invalid": err ? true : undefined } as const;
          return (
            <label key={f.path} className={`field ${f.type === "longtext" ? "sm:col-span-2" : ""}`} htmlFor={name}>
              {label}
              {f.type === "longtext" ? <textarea className="input" rows={4} {...common} />
                : f.type === "date" ? <input className="input" type="date" {...common} />
                : f.type === "money" ? <input className="input" inputMode="decimal" placeholder="1200000" {...common} />
                : f.type === "number" ? <input className="input" inputMode="numeric" {...common} />
                : <input className="input" {...common} />}
              {err && <span role="alert" className="text-xs font-semibold" style={{ color: "var(--red-ink)" }}>{err}</span>}
              {!err && f.type === "money" && <span className="faint text-xs font-normal">Rupees, without the ₹ sign. Shown in the letter as ₹12,00,000.</span>}
            </label>
          );
        })}
      </div>
      {state?.error && <p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{state.error}</p>}
      {state?.errors && Object.keys(state.errors).some((k) => !fields.some((f) => f.path === k)) && (
        <p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{Object.entries(state.errors).filter(([k]) => !fields.some((f) => f.path === k)).map(([, m]) => m).join(" ")}</p>
      )}
      <div><button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Making the PDF…" : "Make the document"}</button></div>
    </form>
  );
}
