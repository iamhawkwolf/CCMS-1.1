"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { TOUR, type TourStep } from "./tour-content";

const OPEN_EVENT = "br-tour-open";
const KEY = "br-tour";
const HL = "tour-hl";

/** The button that opens the tour. Lives in the demo banner. */
export function TourButton() {
  return (
    <button type="button" className="btn btn-sm btn-primary" onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      Take the tour
    </button>
  );
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait up to `ms` for something to appear on the page. */
async function until<T>(find: () => T | null | undefined, ms: number, dead: () => boolean): Promise<T | null> {
  const end = Date.now() + ms;
  while (Date.now() < end && !dead()) {
    const got = find();
    if (got) return got;
    await wait(150);
  }
  return null;
}

function findHeading(text: string): HTMLElement | null {
  const want = text.trim().toLowerCase();
  const all = Array.from(document.querySelectorAll<HTMLElement>("main h1, main h2, main h3"));
  return all.find((h) => (h.textContent ?? "").trim().toLowerCase() === want) ?? all.find((h) => (h.textContent ?? "").toLowerCase().includes(want)) ?? null;
}

function firstLinkUnder(prefix: string): string | null {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("main a[href]"));
  for (const a of links) {
    const href = a.getAttribute("href") ?? "";
    if (!href.startsWith(prefix)) continue;
    const rest = href.slice(prefix.length);
    if (!rest || /[/?#]/.test(rest) || rest === "new") continue;
    return href;
  }
  return null;
}

interface Saved { open: boolean; t: number | null; s: number }

/** A guided tour of the demo: pick an area, then step through the things inside it. */
export function Tour({ isAdmin }: { isAdmin: boolean }) {
  const router = useRouter();
  const topics = TOUR.filter((t) => !t.adminOnly || isAdmin);
  const [open, setOpen] = useState(false);
  const [t, setT] = useState<number | null>(null); // topic index, null = the list of areas
  const [s, setS] = useState(0); // step index inside the topic
  const [note, setNote] = useState("");
  const restored = useRef(false);
  const marked = useRef<HTMLElement | null>(null);

  // Remember where the person was, so a reload does not lose the tour.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (raw) {
        const v = JSON.parse(raw) as Saved;
        if (v.open && (v.t === null || (v.t >= 0 && v.t < topics.length))) { setOpen(true); setT(v.t); setS(v.s ?? 0); }
      }
    } catch { /* storage can be blocked; the tour still works */ }
    restored.current = true;
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, [topics.length]);
  useEffect(() => {
    if (!restored.current) return;
    try { sessionStorage.setItem(KEY, JSON.stringify({ open, t, s } satisfies Saved)); } catch { /* ignore */ }
  }, [open, t, s]);

  const topic = t === null ? null : topics[t] ?? null;
  const step: TourStep | null = topic ? topic.steps[s] ?? null : null;

  const unmark = useCallback(() => {
    marked.current?.classList.remove(HL);
    marked.current = null;
  }, []);

  // Go to the page for this step and point at the thing it talks about.
  useEffect(() => {
    unmark();
    setNote("");
    if (!open || !step) return;
    let dead = false;
    const isDead = () => dead;
    (async () => {
      const here = () => window.location.pathname;
      if (step.route && here() !== step.route && !step.follow) {
        router.push(step.route);
        await until(() => (here() === step.route ? true : null), 6000, isDead);
      }
      if (step.follow) {
        if (step.route && here() !== step.route) {
          router.push(step.route);
          await until(() => (here() === step.route ? true : null), 6000, isDead);
        }
        const href = await until(() => firstLinkUnder(step.follow!), 6000, isDead);
        if (dead) return;
        if (!href) { setNote("There is nothing in this list yet, so there is nothing to open. Reset the demo data to get sample records."); return; }
        if (here() !== href) {
          router.push(href);
          await until(() => (here() === href ? true : null), 6000, isDead);
        }
      }
      if (dead) return;
      const el = await until<HTMLElement>(() => (step.focus ? findHeading(step.focus) : step.target ? document.querySelector<HTMLElement>(step.target) : null), 4000, isDead);
      if (dead || !el) return;
      el.classList.add(HL);
      marked.current = el;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    })();
    return () => { dead = true; unmark(); };
  }, [open, t, s, step, router, unmark]);

  const close = useCallback(() => { setOpen(false); unmark(); }, [unmark]);

  const total = topic?.steps.length ?? 0;
  const next = useCallback(() => {
    if (t === null) return;
    if (s + 1 < total) setS(s + 1);
    else if (t + 1 < topics.length) { setT(t + 1); setS(0); }
    else { setT(null); setS(0); }
  }, [t, s, total, topics.length]);
  const back = useCallback(() => {
    if (t === null) return;
    if (s > 0) setS(s - 1);
    else if (t > 0) { setT(t - 1); setS(topics[t - 1]!.steps.length - 1); }
    else { setT(null); setS(0); }
  }, [t, s, topics]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, next, back]);

  if (!open) return null;

  const last = t !== null && t === topics.length - 1 && s === total - 1;

  return (
    <aside role="dialog" aria-label="Guided tour" className="tour-panel">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="faint text-[.7rem] font-semibold uppercase tracking-wide">
            {topic ? `${topic.title} · step ${s + 1} of ${total}` : "Guided tour"}
          </div>
          <h2 className="mt-0.5 text-base font-semibold leading-snug">{step ? step.title : "What would you like to see?"}</h2>
        </div>
        <button type="button" className="icon-btn shrink-0" aria-label="Close the tour" onClick={close}>×</button>
      </div>

      {!topic && (
        <>
          <p className="faint mb-3 text-sm">Pick an area, or start at the beginning. Each area explains the main screen first, then the parts inside it.</p>
          <ol className="m-0 grid list-none gap-1.5 p-0">
            {topics.map((tp, i) => (
              <li key={tp.id}>
                <button type="button" className="tour-topic" onClick={() => { setT(i); setS(0); }}>
                  <span className="block text-sm font-semibold">{tp.title}</span>
                  <span className="faint block text-xs">{tp.summary} · {tp.steps.length} steps</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex justify-end">
            <button type="button" className="btn btn-sm btn-primary" onClick={() => { setT(0); setS(0); }}>Start from the beginning</button>
          </div>
        </>
      )}

      {topic && step && (
        <>
          <p className="m-0 text-sm leading-relaxed">{step.body}</p>
          {step.points && (
            <ul className="mb-0 mt-2 grid gap-1 pl-4 text-sm">
              {step.points.map((p) => <li key={p}>{p}</li>)}
            </ul>
          )}
          {note && <p className="mt-2 text-sm" style={{ color: "var(--red-ink)" }}>{note}</p>}
          <div className="tour-dots" aria-hidden>
            {topic.steps.map((_, i) => <span key={i} data-on={i === s ? "true" : i < s ? "done" : "false"} />)}
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <button type="button" className="btn btn-sm" onClick={() => { setT(null); setS(0); }}>All areas</button>
            <div className="flex gap-2">
              <button type="button" className="btn btn-sm" onClick={back}>Back</button>
              <button type="button" className="btn btn-sm btn-primary" onClick={last ? close : next}>{last ? "Finish" : s + 1 === total ? "Next area" : "Next"}</button>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
