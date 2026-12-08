"use client";
import { useRef, useState } from "react";

/** Copies a link to the clipboard. Falls back to selecting the text when the browser blocks the clipboard (an older browser, or a page that is not on https). */
export function CopyButton({ text, label = "Copy link" }: { text: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const field = useRef<HTMLInputElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
      setTimeout(() => setState("idle"), 2500);
    } catch {
      field.current?.focus();
      field.current?.select();
      setState("manual");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={field} className="input !w-auto min-w-0 flex-1 text-xs" readOnly value={text} aria-label="Job link" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className="btn btn-sm btn-primary" onClick={copy}>{state === "copied" ? "Copied" : label}</button>
      <span className="faint text-xs" role="status" aria-live="polite">{state === "copied" ? "The link is on your clipboard." : state === "manual" ? "Press Ctrl+C (or hold and copy) to copy the selected link." : ""}</span>
    </div>
  );
}
