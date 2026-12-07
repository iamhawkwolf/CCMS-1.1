"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

const typing = (el: EventTarget | null): boolean => {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
};

/**
 * The search box in the top bar, and the keyboard shortcuts (T26.6): "/" jumps to it; "n" then "t", "i" or "c" starts a new task, invoice or
 * client; Escape leaves the box. Nothing fires while someone is typing in a field or holding Ctrl, Alt or Cmd.
 */
export function SearchBox() {
  const ref = useRef<HTMLInputElement>(null);
  const router = useRouter();
  useEffect(() => {
    let chord = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape" && document.activeElement === ref.current) { ref.current?.blur(); return; }
      if (typing(e.target)) return;
      if (e.key === "/") { e.preventDefault(); ref.current?.focus(); ref.current?.select(); return; }
      if (e.key.toLowerCase() === "n") { chord = Date.now(); return; }
      if (chord && Date.now() - chord < 1500) {
        const to = ({ t: "/app/tasks/new", i: "/app/invoices/new", c: "/app/clients/new" } as Record<string, string>)[e.key.toLowerCase()];
        chord = 0;
        if (to) { e.preventDefault(); router.push(to); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
  return (
    <form action="/app/search" role="search" className="flex items-center">
      <input ref={ref} name="q" type="search" className="input !h-9 !w-36 !py-1 sm:!w-48" placeholder="Search  ( / )" aria-label="Search clients, candidates, employees, invoices and tasks" title="Press / to search. Press N then T, I or C to add a task, invoice or client." maxLength={80} autoComplete="off" />
    </form>
  );
}
