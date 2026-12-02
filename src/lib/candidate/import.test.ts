import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { detectDelimiter, parseCsv, toCsv } from "./csv";
import { checkMapping, guessMapping, mappingFromForm, planImport, readMoney, readNotice, readRow, reportRows } from "./import";
import { readXlsx } from "./xlsx";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, line breaks inside quotes and a BOM", () => {
    const rows = parseCsv('\uFEFFName,Skills,Note\r\n"Nair, Priya","Tally, GST","said ""yes""\nthen left"\r\nRavi,,\r\n\r\n');
    expect(rows).toEqual([["Name", "Skills", "Note"], ["Nair, Priya", "Tally, GST", 'said "yes"\nthen left'], ["Ravi", "", ""]]);
  });
  it("copes with semicolons and tabs, and a last line with no newline", () => {
    expect(detectDelimiter("a;b;c")).toBe(";");
    expect(detectDelimiter('"a;b"\tc\td')).toBe("\t");
    expect(parseCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("returns nothing for an empty file", () => {
    expect(parseCsv("")).toEqual([]);
    expect(parseCsv("\n\n")).toEqual([]);
  });
});

describe("toCsv", () => {
  it("quotes where needed and defuses formulas", () => {
    expect(toCsv([["a", 'b,"c"'], ["=cmd()", "+91 98450 12345"]])).toBe('a,"b,""c"""\r\n\'=cmd(),+91 98450 12345\r\n');
  });
});

/** A minimal stored-or-deflated zip, enough for the reader. */
function zip(files: Record<string, string>, deflate = true): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content);
    const data = deflate ? deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

const SHEET = `<?xml version="1.0"?><worksheet><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Skills</t></is></c></row>
<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>9845012345</v></c><c r="C2" t="s"><v>3</v></c><c r="D2" t="str"><v>Tally &amp; GST</v></c></row>
<row r="3"></row>
<row r="4"><c r="A4" t="s"><v>4</v></c></row>
</sheetData></worksheet>`;
const STRINGS = `<sst><si><t>Name</t></si><si><t>Phone</t></si><si><t>Priya Nair</t></si><si><r><t>Ban</t></r><r><t>galore</t></r></si><si><t xml:space="preserve">Ravi &lt;K&gt;</t></si></sst>`;

describe("readXlsx", () => {
  for (const deflate of [true, false]) {
    it(`reads the first sheet (${deflate ? "deflated" : "stored"})`, () => {
      const rows = readXlsx(zip({ "xl/worksheets/sheet1.xml": SHEET, "xl/sharedStrings.xml": STRINGS }, deflate));
      expect(rows).toEqual([["Name", "Phone", "", "Skills"], ["Priya Nair", "9845012345", "Bangalore", "Tally & GST"], ["Ravi <K>"]]);
    });
  }
  it("says so when it is not an Excel file", () => {
    expect(() => readXlsx(Buffer.from("just some text, not a zip file at all, definitely"))).toThrow(/Excel/);
  });
  it("says so when there is no sheet", () => {
    expect(() => readXlsx(zip({ "docProps/app.xml": "<x/>" }))).toThrow(/No sheet/);
  });
});

describe("guessMapping", () => {
  it("matches common headers once each, exact names first", () => {
    const m = guessMapping(["Candidate Name", "Mobile No", "E-mail", "Current CTC", "Expected CTC", "Total Experience", "Notice Period", "Current Location", "Key Skills", "Employer"]);
    expect(m).toEqual({ name: 0, phone: 1, email: 2, currentCtc: 3, expectedCtc: 4, experienceYears: 5, noticeDays: 6, location: 7, skills: 8, currentCompany: 9 });
  });
  it("leaves unknown columns alone", () => {
    expect(guessMapping(["Name", "Favourite colour"])).toEqual({ name: 0 });
    expect(checkMapping({})).toMatch(/name/);
    expect(checkMapping({ name: 0 })).toBeNull();
  });
});

describe("mappingFromForm", () => {
  it("keeps valid, unique columns", () => {
    expect(mappingFromForm({ map_name: "0", map_phone: "2", map_email: "2", map_skills: "9", map_tags: "x", map_location: "" }, 4)).toEqual({ name: 0, phone: 2 });
  });
});

describe("cell clean-up", () => {
  it("reads money", () => {
    expect(readMoney("12 LPA")).toBe("1200000");
    expect(readMoney("₹12,00,000")).toBe("1200000");
    expect(readMoney("850000.0")).toBe("850000");
    expect(readMoney("")).toBe("");
    expect(readMoney("negotiable")).toBe("negotiable");
  });
  it("reads notice periods", () => {
    expect(readNotice("30 days")).toBe("30");
    expect(readNotice("2 months")).toBe("60");
    expect(readNotice("Immediate")).toBe("0");
    expect(readNotice("1 week")).toBe("7");
    expect(readNotice("soon")).toBe("soon");
  });
});

describe("planImport", () => {
  const mapping = guessMapping(["Name", "Phone", "Email", "Expected CTC", "Notice", "Skills"]);
  const existing = { phone: new Map([["9845099999", "cand-existing"]]), email: new Map([["old@x.in", "cand-old"]]) };
  const rows = [
    ["Priya Nair", "9845012345", "priya@x.in", "9 LPA", "30 days", "Tally, GST"],
    ["", "9845000001", "", "", "", ""], // no name
    ["Ravi", "123", "", "", "", ""], // bad phone
    ["Meera", "98450 99999", "", "", "", ""], // phone already in the pool
    ["Karan", "", "OLD@x.in", "", "", ""], // email already in the pool
    ["Priya N", "+91 98450 12345", "", "", "", ""], // repeats row 2 of this file by phone
    ["", "", "", "", "", ""], // blank row is ignored
    ["Sunita", "9845012399.0", "", "850000", "immediate", ""],
  ];
  const plan = planImport(rows, mapping, existing);
  it("creates the good rows, with the cell clean-up applied", () => {
    expect(plan.toCreate.map((r) => [r.row, r.details.name, r.details.expectedCtc, r.details.noticeDays])).toEqual([[2, "Priya Nair", 900000, 30], [9, "Sunita", 850000, 0]]);
    expect(plan.toCreate[1]!.details.phone).toBe("9845012399");
  });
  it("reports bad rows with the sheet's row number", () => {
    expect(plan.errors.map((e) => [e.row, e.reason])).toEqual([[3, "Enter the candidate's name."], [4, "The phone number needs at least 10 digits."]]);
  });
  it("skips people already in the pool or repeated in the file, and says why", () => {
    expect(plan.duplicates.map((d) => [d.row, d.matches, d.existingId])).toEqual([[5, "phone number", "cand-existing"], [6, "email address", "cand-old"], [7, "phone number", null]]);
  });
  it("writes a report of everything not imported, in sheet order", () => {
    const rep = reportRows(["Name", "Phone", "Email", "Expected CTC", "Notice", "Skills"], plan);
    expect(rep[0]).toEqual(["Row", "Result", "Name", "Phone", "Email", "Expected CTC", "Notice", "Skills"]);
    expect(rep.slice(1).map((r) => r[0])).toEqual(["3", "4", "5", "6", "7"]);
    expect(rep[1]![1]).toContain("Not imported");
    expect(rep[3]![1]).toContain("Skipped");
  });
});

describe("readRow phone clean-up", () => {
  const m = { name: 0, phone: 1 };
  it("removes the .0 a spreadsheet adds, and rejects a number that lost its digits to E+ form", () => {
    expect("details" in readRow(["A Person", "9811100001.0"], m, 2) && (readRow(["A Person", "9811100001.0"], m, 2) as { details: { phone: string } }).details.phone).toBe("9811100001");
    const bad = readRow(["A Person", "9.8111E+09"], m, 3);
    expect("reason" in bad && bad.reason).toMatch(/10 digits/);
  });
});
