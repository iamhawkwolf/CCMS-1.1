"use client";
// The one place the Banyanroot loading animation lives. Use these everywhere something takes a moment:
//   <LoadingMark />      inline, inside a page or card
//   <LoadingScreen />    a whole page area (route loading.tsx files)
//   <LoadingOverlay />   covers the page while an action runs
//   <PendingButton />    a submit button that shows the overlay while its form is being processed
// The animation itself is the `animate` mode of <Logo> (topnav.tsx) styled by the .br-anim rules in globals.css.
import { useFormStatus } from "react-dom";
import { Logo } from "@/components/topnav";

interface MarkProps { label?: string; hint?: string; size?: number }

export function LoadingMark({ label = "Loading", hint, size = 64 }: MarkProps) {
  return (
    <div className="loading-mark" role="status" aria-live="polite">
      <span className="loading-mark-logo"><Logo size={size} animate /></span>
      <span className="font-medium" style={{ color: "var(--ink)" }}>{label}...</span>
      {hint && <span className="faint text-xs">{hint}</span>}
    </div>
  );
}

/** For route-level loading.tsx files: centred in the space the page will take. */
export function LoadingScreen(props: MarkProps & { tall?: boolean }) {
  return <div style={{ minHeight: props.tall ? "70vh" : undefined, display: "grid", placeItems: "center" }}><LoadingMark {...props} /></div>;
}

/** Covers the page, for actions that can take several seconds. */
export function LoadingOverlay({ label = "Working", hint, size = 84 }: MarkProps) {
  return <div className="loading-full"><LoadingMark label={label} hint={hint} size={size} /></div>;
}

type ButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type"> & {
  /** Text while pending. */
  pendingText?: string;
  /** Overlay words; when omitted no overlay is shown, only the button changes. */
  overlay?: string;
  overlayHint?: string;
};

/** A submit button for server-action forms. Must sit inside the <form>; shows the animated mark while the action runs. */
export function PendingButton({ pendingText = "One moment...", overlay, overlayHint, children, disabled, ...rest }: ButtonProps) {
  const { pending } = useFormStatus();
  return (
    <>
      <button {...rest} type="submit" disabled={disabled || pending}>{pending ? pendingText : children}</button>
      {pending && overlay && <LoadingOverlay label={overlay} hint={overlayHint} />}
    </>
  );
}
