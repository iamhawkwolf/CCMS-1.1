"use client";
import { startTransition, useActionState, useEffect, useRef, type ReactNode } from "react";

/** What a server action returns to its form: an error to show, or a short confirmation. */
export type FormState = { error?: string; ok?: string } | undefined;
export type FormAction = (prev: FormState, form: FormData) => Promise<FormState>;

/**
 * A form that runs a server action and shows its answer under the fields. What was typed stays in the boxes when
 * the action reports an error (React would otherwise clear them); on success it can clear them.
 */
export function ActionForm({ action, submit = "Save", children, className = "grid gap-3", resetOnOk = false, small = false, danger = false, encType }: { action: FormAction; submit?: string; children?: ReactNode; className?: string; resetOnOk?: boolean; small?: boolean; danger?: boolean; encType?: string }) {
  const [state, dispatch, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && resetOnOk) ref.current?.reset(); }, [state, resetOnOk]);
  return (
    <form
      ref={ref}
      className={className}
      encType={encType}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => dispatch(data));
      }}
    >
      {children}
      {state?.error && <p role="alert" className="badge b-red" style={{ textTransform: "none", whiteSpace: "pre-line" }}>{state.error}</p>}
      {state?.ok && <p role="status" className="badge b-green" style={{ textTransform: "none", whiteSpace: "pre-line" }}>{state.ok}</p>}
      <div><button className={`btn btn-sm ${danger ? "btn-danger" : "btn-primary"}`} type="submit" disabled={pending}>{pending ? "Working…" : submit}</button></div>
    </form>
  );
}
