"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import type { ReactNode } from "react";
import { LoadingOverlay } from "@/components/loading";

export interface AuthField { name: string; label: string; type?: string; autoComplete?: string; placeholder?: string; defaultValue?: string }
export type AuthState = { error?: string; /** Non-secret values to put back after a failed submit (React clears the form otherwise). */ values?: Record<string, string> } | undefined;

/** A password box with a Show / Hide button, so a typing slip can be seen before it locks anyone out. */
function PasswordInput({ name, autoComplete, placeholder }: { name: string; autoComplete?: string; placeholder?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <input className="input" style={{ paddingRight: "4.5rem" }} name={name} type={shown ? "text" : "password"} autoComplete={autoComplete} placeholder={placeholder} required />
      <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-semibold accent" onClick={() => setShown((v) => !v)} aria-pressed={shown} aria-label={shown ? "Hide password" : "Show password"}>{shown ? "Hide" : "Show"}</button>
    </span>
  );
}

export function AuthForm({ action, fields, submit, alt, below }: { action: (s: AuthState, f: FormData) => Promise<AuthState>; fields: AuthField[]; submit: string; alt?: { text: string; href: string; label: string }; below?: ReactNode }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="grid gap-4">
      {fields.map((f) => (
        <label key={f.name} className="field">
          <span>{f.label}</span>
          {f.type === "password" ? (
            <PasswordInput name={f.name} autoComplete={f.autoComplete} placeholder={f.placeholder} />
          ) : (
            <input className="input" name={f.name} type={f.type ?? "text"} autoComplete={f.autoComplete} placeholder={f.placeholder} defaultValue={state?.values?.[f.name] ?? f.defaultValue} required />
          )}
        </label>
      ))}
      {state?.error && (
        <p role="alert" className="badge b-red" style={{ borderRadius: 12, padding: ".6rem .8rem", fontSize: ".85rem" }}>
          {state.error}
        </p>
      )}
      <button className="btn btn-primary mt-1" type="submit" disabled={pending}>{pending ? "One moment…" : submit}</button>
      {pending && <LoadingOverlay label="Please wait" size={72} />}
      {below && <div className="text-center">{below}</div>}
      {alt && (
        <p className="dim text-center text-sm">
          {alt.text} <Link href={alt.href} className="accent font-semibold">{alt.label}</Link>
        </p>
      )}
    </form>
  );
}
