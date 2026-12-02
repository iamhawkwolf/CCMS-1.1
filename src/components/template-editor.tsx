"use client";
import { useActionState, useMemo, useRef, useState } from "react";
import { parseBlocks } from "@/lib/docs/blocks";
import { groupedFields, sampleData } from "@/lib/docs/fields";
import { renderText, usedFields, validateTemplate } from "@/lib/docs/template";
import { BlocksPreview } from "@/components/blocks-preview";
import type { TemplateFormState } from "@/app/app/templates/actions";

type Action = (s: TemplateFormState, f: FormData) => Promise<TemplateFormState>;

export function TemplateEditor({ action, initial, canEdit }: { action: Action; initial: { name: string; title: string; body: string }; canEdit: boolean }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [name, setName] = useState(initial.name);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const area = useRef<HTMLTextAreaElement>(null);
  const groups = useMemo(() => groupedFields(), []);
  const issues = useMemo(() => validateTemplate(title, body), [title, body]);
  const preview = useMemo(() => {
    if (issues.length) return null;
    const data = sampleData(usedFields(title, body).map((u) => u.path));
    return { title: renderText(title, data).text, blocks: parseBlocks(renderText(body, data).text) };
  }, [issues, title, body]);

  const insert = (text: string) => {
    const el = area.current;
    if (!el) { setBody((b) => b + text); return; }
    const [a, z] = [el.selectionStart, el.selectionEnd];
    setBody(body.slice(0, a) + text + body.slice(z));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + text.length, a + text.length); });
  };

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <form action={formAction} className="grid content-start gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="field"><span>Template name</span><input className="input" name="name" value={name} onChange={(e) => setName(e.target.value)} readOnly={!canEdit} required maxLength={80} /></label>
          <label className="field"><span>Document heading</span><input className="input" name="title" value={title} onChange={(e) => setTitle(e.target.value)} readOnly={!canEdit} required /></label>
        </div>

        {canEdit && (
          <label className="field">
            <span>Insert a field</span>
            <select className="input" value="" onChange={(e) => { if (e.target.value) insert(`{{${e.target.value}}}`); }} aria-label="Insert a field">
              <option value="">Choose a field to add at the cursor…</option>
              {groups.map((g) => (
                <optgroup key={g.group} label={g.group}>{g.fields.map((f) => <option key={f.path} value={f.path}>{f.label} ({f.path})</option>)}</optgroup>
              ))}
            </select>
          </label>
        )}

        <label className="field">
          <span>Letter text</span>
          <textarea ref={area} className="input" name="body" value={body} onChange={(e) => setBody(e.target.value)} readOnly={!canEdit} rows={26} spellCheck required style={{ fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: ".82rem", lineHeight: 1.5, resize: "vertical" }} aria-describedby="cheat" />
        </label>

        <details id="cheat" className="glass-flat px-4 py-3 text-sm">
          <summary className="cursor-pointer font-semibold">How to write a template</summary>
          <ul className="dim mt-2 grid gap-1">
            <li><code>{"{{candidate.name}}"}</code> is replaced with the value typed when the letter is made. Dates, rupee amounts and numbers are formatted for you.</li>
            <li><code>{"{{offer.ctc | words}}"}</code> shows the amount in words. Other formats: <code>upper</code>, <code>lower</code>, <code>title</code>, <code>date</code>, <code>inr</code>.</li>
            <li><code>{"{{#if offer.location}}"}</code> … <code>{"{{/if}}"}</code> keeps the lines between only when that field is filled in (<code>{"{{#unless x}}"}</code> keeps them when it is empty). Put each on its own line.</li>
            <li><code># Heading</code>, <code>## Smaller heading</code>, <code>- bullet</code>, <code>1. numbered</code>, <code>**bold**</code>, <code>---</code> a line, <code>+++</code> a new page.</li>
            <li><code>{">> text"}</code> aligns right, <code>{">< text"}</code> centres. A blank line starts a new paragraph; single line breaks are kept.</li>
            <li><code>| Item | Amount |</code> then <code>|---|---|</code> then more <code>|</code> rows makes a table.</li>
            <li><code>[[signature]]</code> adds your signature image (if uploaded), name and designation.</li>
          </ul>
        </details>

        {canEdit && (
          <>
            <label className="field"><span>What changed (optional)</span><input className="input" name="note" maxLength={200} placeholder="For example: added probation clause" /></label>
            {issues.length > 0 && (
              <ul role="alert" className="badge b-red grid gap-1" style={{ textTransform: "none", borderRadius: 12, padding: ".6rem .8rem", fontSize: ".85rem" }}>
                {issues.map((i, k) => <li key={k}>{i.line ? `Line ${i.line}: ` : "Heading: "}{i.message}</li>)}
              </ul>
            )}
            {state?.error && <p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{state.error}</p>}
            {state?.issues && <ul role="alert" className="badge b-red grid gap-1" style={{ textTransform: "none" }}>{state.issues.map((i, k) => <li key={k}>{i.line ? `Line ${i.line}: ` : "Heading: "}{i.message}</li>)}</ul>}
            {state?.saved && <p role="status" className="badge b-green" style={{ textTransform: "none" }}>{state.saved.changed ? `Saved as version ${state.saved.version}` : "No changes to save"}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn btn-primary" type="submit" disabled={pending || issues.length > 0}>{pending ? "Saving…" : "Save as new version"}</button>
            </div>
          </>
        )}
      </form>

      <div className="grid content-start gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="h-section">Preview with sample data</h2>
          <form method="post" action="/api/templates/preview" target="_blank">
            <input type="hidden" name="title" value={title} />
            <input type="hidden" name="body" value={body} />
            <button className="btn btn-sm" type="submit" disabled={issues.length > 0}>Open as PDF</button>
          </form>
        </div>
        <div className="glass-flat p-5">
          {preview ? (
            <>
              <div className="mb-3 text-center text-base font-bold">{preview.title}</div>
              <BlocksPreview blocks={preview.blocks} />
            </>
          ) : <p className="dim text-sm">Fix the problems listed on the left to see the preview.</p>}
        </div>
        <p className="faint text-xs">The on-screen preview is a rough picture. "Open as PDF" shows the real page, with your letterhead and signature.</p>
      </div>
    </div>
  );
}
