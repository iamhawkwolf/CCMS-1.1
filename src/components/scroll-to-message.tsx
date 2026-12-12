"use client";
// After a form sends the person back to the page, the result message sits at the top while they were far down.
// This brings it into view so a click never looks like it did nothing.
import { useEffect, useRef, type ReactNode } from "react";

export function ScrollToMessage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, []);
  return <div ref={ref} className="mb-4 scroll-mt-24">{children}</div>;
}
