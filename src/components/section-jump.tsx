"use client";
// A row of links that jump to the sections of a long page. Only sections that are actually on the page are listed, and it
// stays at the top of the screen while you scroll.
import { useEffect, useState } from "react";

export function SectionJump({ sections }: { sections: Array<{ id: string; label: string }> }) {
  const [present, setPresent] = useState<Array<{ id: string; label: string }>>([]);
  useEffect(() => { setPresent(sections.filter((s) => document.getElementById(s.id))); }, [sections]);
  if (present.length < 2) return null;
  return (
    <nav aria-label="Jump to a section" className="sticky top-0 z-30 -mx-1 mb-4 flex gap-2 overflow-x-auto px-1 py-2 backdrop-blur" style={{ background: "color-mix(in srgb, var(--bg, #fff) 80%, transparent)" }}>
      {present.map((s) => <a key={s.id} href={`#${s.id}`} className="tab flex-none text-sm">{s.label}</a>)}
    </nav>
  );
}
