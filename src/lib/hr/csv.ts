// A small CSV reader: quoted cells, doubled quotes, commas or tabs, Windows line endings and a leading BOM.
// Spreadsheets save as CSV, so this is the import format for employees (and later candidates).
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const first = src.split("\n", 1)[0] ?? "";
  const sep = first.includes("\t") && !first.includes(",") ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n") { row.push(cell.trim()); cell = ""; if (row.some((c) => c !== "")) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

const norm = (h: string): string => h.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Turns the header row into field names using a table of accepted spellings. Unknown columns are reported. */
export function mapHeaders(header: string[], aliases: Record<string, string[]>): { index: Record<string, number>; unknown: string[] } {
  const lookup = new Map<string, string>();
  for (const [field, names] of Object.entries(aliases)) for (const n of [field, ...names]) lookup.set(norm(n), field);
  const index: Record<string, number> = {};
  const unknown: string[] = [];
  header.forEach((h, i) => {
    const field = lookup.get(norm(h));
    if (!field) { if (h.trim()) unknown.push(h.trim()); return; }
    if (!(field in index)) index[field] = i;
  });
  return { index, unknown };
}
