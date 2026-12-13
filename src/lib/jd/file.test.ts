import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { MAX_JD_BYTES, readJdFile } from "./file";

async function docx(paragraphs: string[]): Promise<Buffer> {
  const z = new JSZip();
  z.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  z.file("_rels/.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  z.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`);
  return Buffer.from(await z.generateAsync({ type: "uint8array" }));
}

describe("readJdFile", () => {
  it("reads the text of a Word file", async () => {
    const r = await readJdFile(await docx(["Senior Accountant", "Five years of Tally and GST filing experience needed."]), "jd.docx");
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.text).toContain("Senior Accountant"); expect(r.text).toContain("GST filing"); }
  });
  it("decides the kind from the bytes, not the name", async () => { expect((await readJdFile(await docx(["A long enough job description line here."]), "jd.pdf")).ok).toBe(true); });
  it("refuses other file kinds and explains old .doc", async () => {
    const a = await readJdFile(Buffer.from("just some text that is long enough to read"), "jd.txt");
    expect(a.ok).toBe(false);
    const b = await readJdFile(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]), "jd.doc");
    expect(!b.ok && b.error).toMatch(/\.docx or PDF/);
  });
  it("refuses empty and oversized files", async () => {
    expect((await readJdFile(Buffer.alloc(0))).ok).toBe(false);
    expect((await readJdFile(Buffer.alloc(MAX_JD_BYTES + 1))).ok).toBe(false);
  });
  it("says so when a file has no readable text", async () => {
    const r = await readJdFile(await docx(["hi"]), "x.docx");
    expect(!r.ok && r.error).toMatch(/No readable text/);
  });
  it("does not throw on a damaged file", async () => {
    const r = await readJdFile(Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("garbage")]), "x.pdf");
    expect(r.ok).toBe(false);
  });
});
