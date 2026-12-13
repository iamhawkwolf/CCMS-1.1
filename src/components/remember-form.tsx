"use client";
// A form that gets back what was typed when its server action sends the person back to the page with an error.
// The values are kept in this browser tab only (sessionStorage), are put back only when the page comes back with an error
// in the address, and are dropped as soon as the page opens without one. Files and passwords are never kept.
import { useEffect, useRef, type FormHTMLAttributes } from "react";

type Saved = Record<string, string[]>;
const key = (id: string) => `remember-form:${id}`;

function readForm(form: HTMLFormElement): Saved {
  const out: Saved = {};
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) || !el.name) continue;
    if (el instanceof HTMLInputElement && (el.type === "file" || el.type === "password" || el.type === "submit" || el.type === "hidden")) continue;
    const list = (out[el.name] ??= []);
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) { if (el.checked) list.push(el.value); }
    else if (el instanceof HTMLSelectElement && el.multiple) list.push(...Array.from(el.selectedOptions).map((o) => o.value));
    else list.push(el.value);
  }
  return out;
}

function writeForm(form: HTMLFormElement, saved: Saved): void {
  const seen: Record<string, number> = {};
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) || !el.name || !(el.name in saved)) continue;
    if (el instanceof HTMLInputElement && (el.type === "file" || el.type === "password" || el.type === "submit" || el.type === "hidden")) continue;
    const vals = saved[el.name]!;
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) el.checked = vals.includes(el.value);
    else if (el instanceof HTMLSelectElement && el.multiple) Array.from(el.options).forEach((o) => { o.selected = vals.includes(o.value); });
    else { const n = (seen[el.name] = (seen[el.name] ?? -1) + 1); el.value = vals[n] ?? vals[0] ?? ""; }
  }
}

export function RememberForm({ id, children, onSubmit, ...rest }: { id: string } & FormHTMLAttributes<HTMLFormElement>) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    let raw: string | null = null;
    try { raw = sessionStorage.getItem(key(id)); sessionStorage.removeItem(key(id)); } catch { /* storage unavailable */ }
    if (!raw || !new URLSearchParams(window.location.search).has("error")) return;
    try { writeForm(form, JSON.parse(raw) as Saved); form.closest("details")?.setAttribute("open", ""); } catch { /* bad data: ignore */ }
  }, [id]);
  return (
    <form
      {...rest}
      ref={ref}
      onSubmit={(e) => {
        try { sessionStorage.setItem(key(id), JSON.stringify(readForm(e.currentTarget))); } catch { /* ignore */ }
        onSubmit?.(e);
      }}
    >
      {children}
    </form>
  );
}
