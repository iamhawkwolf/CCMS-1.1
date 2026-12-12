"use client";
// A submit button for a server-action form that first asks "are you sure?" and then stays disabled until the action
// has finished, so a slow click is never sent twice. Must sit inside the <form>.
import { useFormStatus } from "react-dom";

type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick"> & {
  /** The question to ask. Leave out to only disable the button while it works. */
  confirm?: string;
  pendingText?: string;
};

export function ConfirmButton({ confirm: question, pendingText, children, disabled, ...rest }: Props) {
  const { pending } = useFormStatus();
  return (
    <button
      {...rest}
      type="submit"
      disabled={disabled || pending}
      onClick={(e) => { if (question && !window.confirm(question)) e.preventDefault(); }}
    >
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
