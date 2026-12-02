import { Logo } from "@/components/topnav";

/** The Banyanroot mark, animated, with a line of words. Used wherever a page or an action is taking a moment. */
export function LoadingMark({ label = "Loading", hint, size = 64 }: { label?: string; hint?: string; size?: number }) {
  return (
    <div className="loading-mark" role="status" aria-live="polite">
      <span className="ring"><Logo size={size} animate /></span>
      <span className="font-medium" style={{ color: "var(--ink)" }}>{label}...</span>
      {hint && <span className="faint text-xs">{hint}</span>}
    </div>
  );
}
