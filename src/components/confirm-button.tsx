"use client";
// A submit button for a server-action form that first asks "are you sure?" and then stays disabled until the action
// has finished, so a slow click is never sent twice. Must sit inside the <form>.
import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";

type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick"> & {
  /** The question to ask. Leave out to only disable the button while it works. */
  confirm?: string;
  pendingText?: string;
};

export function ConfirmButton({ confirm: question, pendingText, children, disabled, ...rest }: Props) {
  const { pending } = useFormStatus();
  const [asking, setAsking] = useState(false);
  // Asked inside the page rather than in a browser pop-up, which some browsers and tools silently swallow. The second click sends it.
  useEffect(() => { if (!asking) return; const t = setTimeout(() => setAsking(false), 6000); return () => clearTimeout(t); }, [asking]);
  useEffect(() => { if (pending) setAsking(false); }, [pending]);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button
        {...rest}
        type="submit"
        disabled={disabled || pending}
        title={asking ? question : rest.title}
        onClick={(e) => { if (question && !asking) { e.preventDefault(); setAsking(true); } }}
      >
        {pending && pendingText ? pendingText : asking ? "Yes, do it" : children}
      </button>
      {asking && <span role="alert" className="text-xs">{question} <button type="button" className="link" onClick={() => setAsking(false)}>Cancel</button></span>}
    </span>
  );
}
