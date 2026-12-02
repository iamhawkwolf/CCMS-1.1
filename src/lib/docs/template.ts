// Template syntax (T4.1). A template is plain text with:
//   {{candidate.name}}            a field; {{offer.ctc | words}} applies a formatter (upper, lower, title, date, inr, words)
//   {{#if path}} ... {{/if}}      lines kept only when the field has a value ({{#unless path}} keeps them when it has none)
// Layout marks (headings, lists, tables, signature) are read later by blocks.ts. This file only fills in fields,
// so it can be tested without any layout. Values are inserted once and never read as template again.
import { FORMATTERS } from "./format";
import { fieldDef, PATH } from "./fields";

export interface TemplateIssue { line: number; message: string }
export interface FieldUse { path: string; required: boolean }

type Node =
  | { kind: "line"; text: string; line: number }
  | { kind: "if"; path: string; negate: boolean; children: Node[]; line: number };

const DIRECTIVE = /^\s*\{\{\s*(#if|#unless|\/if)\s*([^}\s]*)\s*\}\}\s*$/;
const FIELD = /\{\{\s*([^{}|\s]+)(?:\s*\|\s*([^{}\s]+))?\s*\}\}/g;

const splitLines = (s: string): string[] => s.replace(/\r\n?/g, "\n").split("\n");

function parse(source: string): { nodes: Node[]; issues: TemplateIssue[] } {
  const issues: TemplateIssue[] = [];
  const root: Node[] = [];
  const stack: Array<{ children: Node[]; line: number }> = [{ children: root, line: 0 }];
  splitLines(source).forEach((text, i) => {
    const line = i + 1;
    const d = DIRECTIVE.exec(text);
    if (d) {
      const [, kind, path] = d as unknown as [string, string, string];
      if (kind === "/if") {
        if (stack.length === 1) issues.push({ line, message: "{{/if}} without a matching {{#if}}" });
        else stack.pop();
      } else if (!PATH.test(path)) {
        issues.push({ line, message: `${kind} needs a field name, like {{${kind} offer.location}}` });
      } else {
        const node: Node = { kind: "if", path, negate: kind === "#unless", children: [], line };
        stack[stack.length - 1]!.children.push(node);
        stack.push({ children: node.children, line });
      }
      return;
    }
    stack[stack.length - 1]!.children.push({ kind: "line", text, line });
  });
  for (let k = stack.length - 1; k >= 1; k--) issues.push({ line: stack[k]!.line, message: "This {{#if}} is never closed with {{/if}}" });
  return { nodes: root, issues };
}

function checkLine(text: string, line: number, issues: TemplateIssue[]): void {
  let leftover = text;
  for (const m of text.matchAll(FIELD)) {
    const [whole, path, fmt] = m as unknown as [string, string, string | undefined];
    leftover = leftover.replace(whole, "");
    if (!PATH.test(path)) issues.push({ line, message: `"${path}" is not a valid field name (use letters, digits and dots, like candidate.name)` });
    if (fmt && !FORMATTERS[fmt]) issues.push({ line, message: `Unknown format "${fmt}". Use ${Object.keys(FORMATTERS).join(", ")}` });
  }
  if (/\{\{|\}\}/.test(leftover)) issues.push({ line, message: "A {{ or }} here does not form a field. {{#if}} and {{/if}} must sit on their own lines." });
}

function walk(nodes: Node[], visit: (n: Node & { kind: "line" }, optional: boolean) => void, optional = false, onIf?: (path: string) => void): void {
  for (const n of nodes) {
    if (n.kind === "line") visit(n, optional);
    else { onIf?.(n.path); walk(n.children, visit, true, onIf); }
  }
}

/** Every problem with the title and body, with line numbers (line 0 is the title). Empty means the template is sound. */
export function validateTemplate(title: string, body: string): TemplateIssue[] {
  const issues: TemplateIssue[] = [];
  if (!title.trim()) issues.push({ line: 0, message: "The document needs a title" });
  if (!body.trim()) issues.push({ line: 1, message: "The document body is empty" });
  if (/\n/.test(title.trim())) issues.push({ line: 0, message: "The title must be one line" });
  const t = parse(title);
  walk(t.nodes, (n) => checkLine(n.text, 0, issues));
  issues.push(...t.issues.map((i) => ({ ...i, line: 0 })));
  const b = parse(body);
  issues.push(...b.issues);
  walk(b.nodes, (n) => checkLine(n.text, n.line, issues));
  return issues;
}

/** The fields a template uses. A field is required unless every use of it sits inside an {{#if}} block; the tested field itself is optional. */
export function usedFields(...sources: string[]): FieldUse[] {
  const out = new Map<string, boolean>();
  const note = (path: string, required: boolean) => out.set(path, (out.get(path) ?? false) || required);
  for (const src of sources) {
    const { nodes } = parse(src);
    walk(nodes, (n, optional) => { for (const m of n.text.matchAll(FIELD)) if (PATH.test(m[1]!)) note(m[1]!, !optional); }, false, (p) => { if (!out.has(p)) out.set(p, false); });
  }
  return [...out.entries()].map(([path, required]) => ({ path, required }));
}

/** Protects typed values from being read as layout: a value can contain *, |, and line starts that look like a heading or list. */
export function escapeValue(v: string): string {
  return v
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace(/\\/g, "\\\\")
    .replace(/[*|]/g, (c) => "\\" + c)
    .replace(/\n(?=[#>\-+\[\d])/g, "\n\\");
}

function format(path: string, fmt: string | undefined, value: string): string {
  if (fmt) return FORMATTERS[fmt] ? FORMATTERS[fmt](value) : value;
  const t = fieldDef(path).type;
  if (t === "date") return FORMATTERS.date!(value);
  if (t === "money") return FORMATTERS.inr!(value);
  return value;
}

export interface Rendered { text: string; missing: string[] }

/** Fills in the fields. Fields with no value render as nothing and are listed in `missing` (unless they sit in a skipped block). */
export function renderText(source: string, data: Record<string, string | undefined>): Rendered {
  const { nodes } = parse(source);
  const missing = new Set<string>();
  const has = (p: string) => (data[p] ?? "").trim() !== "";
  const lines: string[] = [];
  const run = (ns: Node[]) => {
    for (const n of ns) {
      if (n.kind === "if") { if (has(n.path) !== n.negate) run(n.children); continue; }
      lines.push(n.text.replace(FIELD, (whole, path: string, fmt?: string) => {
        if (!PATH.test(path) || (fmt && !FORMATTERS[fmt])) return whole;
        if (!has(path)) { missing.add(path); return ""; }
        return escapeValue(format(path, fmt, data[path]!.trim()));
      }));
    }
  };
  run(nodes);
  return { text: lines.join("\n"), missing: [...missing] };
}
