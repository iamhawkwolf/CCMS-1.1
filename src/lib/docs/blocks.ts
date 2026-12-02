// Turns filled-in template text into layout blocks. The marks are few on purpose:
//   # Heading   ## Smaller heading   - bullet   1. numbered   >> right aligned   >< centred
//   | a | b |   a table (a "|---|---|" second line makes the first row a header)
//   ---  a rule     +++  a new page     [[signature]]  the signer's block      **bold**     \* a literal mark
// A blank line ends a paragraph; single line breaks inside a paragraph are kept (good for addresses).
export interface Run { text: string; bold: boolean }

export type Block =
  | { type: "heading"; level: 1 | 2; runs: Run[] }
  | { type: "para"; runs: Run[]; align: "left" | "right" | "center" }
  | { type: "item"; marker: string; runs: Run[] }
  | { type: "table"; header: Run[][] | null; rows: Run[][][] }
  | { type: "rule" }
  | { type: "pagebreak" }
  | { type: "signature" };

const UNESCAPE_MARKS = /\\([\\*|#>\-+\[\]\d])/g;

/** Splits "a **b** c" into runs, honouring \* escapes. An unclosed ** stays bold to the end. */
export function parseInline(s: string): Run[] {
  const runs: Run[] = [];
  let bold = false, buf = "";
  const flush = () => { if (buf) runs.push({ text: buf.replace(UNESCAPE_MARKS, "$1"), bold }); buf = ""; };
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length) { buf += s[i]! + s[i + 1]!; i++; continue; }
    if (s[i] === "*" && s[i + 1] === "*") { flush(); bold = !bold; i++; continue; }
    buf += s[i];
  }
  flush();
  return runs;
}

/** Splits a table row on | but not on \| */
function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  const t = line.trim().replace(/^\|/, "");
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "\\" && t[i + 1] === "|") { cur += "\\|"; i++; continue; }
    if (t[i] === "|") { cells.push(cur.trim()); cur = ""; continue; }
    cur += t[i];
  }
  if (cur.trim() !== "") cells.push(cur.trim());
  return cells;
}

const isDivider = (cells: string[]): boolean => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));

export function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  let align: "left" | "right" | "center" = "left";

  const flushPara = () => {
    if (para.length) blocks.push({ type: "para", runs: parseInline(para.join("\n")), align });
    para = []; align = "left";
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.trimEnd();
    if (line.trim() === "") { flushPara(); continue; }
    let m: RegExpExecArray | null;

    if (line.trim() === "[[signature]]") { flushPara(); blocks.push({ type: "signature" }); continue; }
    if (line.trim() === "+++") { flushPara(); blocks.push({ type: "pagebreak" }); continue; }
    if (/^---+$/.test(line.trim())) { flushPara(); blocks.push({ type: "rule" }); continue; }
    if ((m = /^(#{1,2})\s+(.*)$/.exec(line))) { flushPara(); blocks.push({ type: "heading", level: m[1]!.length === 1 ? 1 : 2, runs: parseInline(m[2]!) }); continue; }
    if ((m = /^-\s+(.*)$/.exec(line))) { flushPara(); blocks.push({ type: "item", marker: "•", runs: parseInline(m[1]!) }); continue; }
    if ((m = /^(\d{1,3})[.)]\s+(.*)$/.exec(line))) { flushPara(); blocks.push({ type: "item", marker: `${m[1]}.`, runs: parseInline(m[2]!) }); continue; }
    if (line.startsWith("|")) {
      flushPara();
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trimStart().startsWith("|")) { rows.push(splitRow(lines[i]!)); i++; }
      i--;
      const hasHeader = rows.length >= 2 && isDivider(rows[1]!);
      const body = rows.filter((r, k) => !(hasHeader && k === 1) && !isDivider(r));
      const cell = (c: string) => parseInline(c);
      blocks.push({ type: "table", header: hasHeader ? body[0]!.map(cell) : null, rows: (hasHeader ? body.slice(1) : body).map((r) => r.map(cell)) });
      continue;
    }
    // Alignment marks start a paragraph of their own.
    if (line.startsWith(">> ") || line.startsWith(">< ")) {
      flushPara();
      align = line.startsWith(">>") ? "right" : "center";
      para.push(line.slice(3));
      // keep following lines in the same aligned paragraph
      while (i + 1 < lines.length && lines[i + 1]!.trim() !== "" && !/^(#{1,2}\s|-\s|\d{1,3}[.)]\s|\||---+$|\+\+\+$|\[\[|>[><]\s)/.test(lines[i + 1]!.trim())) { i++; para.push(lines[i]!.trimEnd()); }
      flushPara();
      continue;
    }
    para.push(line);
  }
  flushPara();
  return blocks;
}

/** Plain text of runs, for titles and tests. */
export const plain = (runs: Run[]): string => runs.map((r) => r.text).join("");
