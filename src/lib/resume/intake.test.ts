import { describe, expect, it } from "vitest";
import { MissingKeyError, decryptSecretStrict as decryptSecret, deriveKey, encryptSecret } from "@/lib/crypto/secret";
import { CORRECTABLE, diffCorrections } from "./corrections";
import { looksScanned, ocrConfig, ocrPdf } from "./ocr";
import { READER_VERSION, readResume } from "./parse";
import { extractEducation, extractEmployers, extractSkills } from "./sections";

describe("secrets", () => {
  const key = deriveKey("a long random test key, 16+ chars");
  it("round-trips and never repeats the same ciphertext", () => {
    const a = encryptSecret("wJalrXUtnFEMI/K7MDENG", key);
    const b = encryptSecret("wJalrXUtnFEMI/K7MDENG", key);
    expect(a).not.toBe(b);
    expect(a).not.toContain("wJalr");
    expect(decryptSecret(a, key)).toBe("wJalrXUtnFEMI/K7MDENG");
    expect(decryptSecret(encryptSecret("", key), key)).toBe("");
  });
  it("detects tampering and the wrong key", () => {
    const enc = encryptSecret("secret", key);
    const parts = enc.split(".");
    parts[3] = Buffer.from("tampered!").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow(/cannot be decrypted/);
    expect(() => decryptSecret(enc, deriveKey("another different key, 16+ chars"))).toThrow(/ENCRYPTION_KEY/);
    expect(() => decryptSecret("nonsense", key)).toThrow(/format/);
  });
  it("refuses a missing or short key", () => {
    expect(() => deriveKey(undefined)).toThrow(MissingKeyError);
    expect(() => deriveKey("short")).toThrow(MissingKeyError);
  });
});

describe("diffCorrections", () => {
  it("lists what was changed, filled in or cleared, ignoring spacing and case", () => {
    const d = diffCorrections(
      { currentCompany: "Acme Ltd", experienceYears: 5, currentCtc: 600000, skills: ["Tally", "GST"], location: null },
      { currentCompany: " acme ltd ", experienceYears: 6, currentCtc: null, skills: ["gst", "tally"], location: "Pune", noticeDays: 30 },
    );
    expect(d).toEqual([
      { field: "experienceYears", extracted: "5", corrected: "6" },
      { field: "currentCtc", extracted: "600000", corrected: null },
      { field: "noticeDays", extracted: null, corrected: "30" },
      { field: "location", extracted: null, corrected: "Pune" },
    ]);
  });
  it("never includes the fields that identify a person", () => {
    expect(CORRECTABLE).not.toContain("name");
    expect(CORRECTABLE).not.toContain("phone");
    expect(CORRECTABLE).not.toContain("email");
    expect(diffCorrections({}, {})).toEqual([]);
  });
});

describe("ocr", () => {
  it("is off unless the provider and a key are both set", () => {
    expect(ocrConfig({})).toBeNull();
    expect(ocrConfig({ OCR_PROVIDER: "claude" })).toBeNull();
    expect(ocrConfig({ ANTHROPIC_API_KEY: "k" })).toBeNull();
    expect(ocrConfig({ OCR_PROVIDER: "claude", ANTHROPIC_API_KEY: "k" })).toMatchObject({ apiKey: "k", model: "claude-haiku-5-5" });
  });
  it("spots a scan by how little text it has", () => {
    expect(looksScanned("  \n ")).toBe(true);
    expect(looksScanned("Priya Nair\nSenior Accountant at Acme with ten years of experience in payroll")).toBe(false);
  });
  const cfg = { apiKey: "k", model: "m", base: "https://api.example.com" };
  it("sends the PDF and returns the transcription", async () => {
    let body: any;
    const f = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ content: [{ type: "text", text: "Priya Nair\nTally" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await ocrPdf(Buffer.from("%PDF-1.4 fake"), cfg, f);
    expect(r).toEqual({ ok: true, text: "Priya Nair\nTally" });
    expect(body.messages[0].content[0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });
  });
  it("never throws: an error reply, an empty reply and a network failure all come back as a message", async () => {
    expect((await ocrPdf(Buffer.from("x"), cfg, (async () => new Response("no", { status: 500 })) as unknown as typeof fetch)).ok).toBe(false);
    expect((await ocrPdf(Buffer.from("x"), cfg, (async () => new Response(JSON.stringify({ content: [] }), { status: 200 })) as unknown as typeof fetch)).ok).toBe(false);
    expect((await ocrPdf(Buffer.from("x"), cfg, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).ok).toBe(false);
    expect((await ocrPdf(Buffer.alloc(11 * 1024 * 1024), cfg)).ok).toBe(false);
  });
});

const RESUME = `Priya Nair
Email: priya.nair@mail.example | Mobile: +91 98450 12345

Summary
Accountant with 7 years of experience in payroll and GST.
Current Company: Sundaram Fabrics
Current CTC: 7.2 LPA
Expected CTC: 8.5 LPA
Notice Period: 30 days

Key Skills
Tally, GST filing; Payroll
• Month-end close
Advanced Excel

Experience
Sundaram Fabrics, Bengaluru - Senior Accountant (Jan 2019 - Present)
Kaveri Mills | Accounts Executive | 2015-2018
Accounts Assistant, Brigade Garments (2012 - 2015)
Handled GST returns and vendor payments.

Education
M.Com, Bangalore University, 2012
B.Com, Mysore University, 2010

Declaration
I hereby declare the above is true.`;

describe("readResume", () => {
  const r = readResume(RESUME);
  it("reads the basic fields and says which reader made them", () => {
    expect(r.fields).toMatchObject({ name: "Priya Nair", email: "priya.nair@mail.example", currentCompany: "Sundaram Fabrics", experienceYears: 7, currentCtc: 720000, expectedCtc: 850000, noticeDays: 30 });
    expect(r.readerVersion).toBe(READER_VERSION);
  });
  it("trusts a name on the first line and a labelled company", () => {
    expect(r.unsure).toEqual([]);
  });
  it("reads skills under their heading, from commas, semicolons and bullets", () => {
    expect(r.skills).toEqual(["Tally", "GST filing", "Payroll", "Month-end close", "Advanced Excel"]);
  });
  it("reads education lines and previous employers (not the current one)", () => {
    expect(r.education).toEqual(["M.Com, Bangalore University, 2012", "B.Com, Mysore University, 2010"]);
    expect(r.employers).toEqual(["Kaveri Mills", "Brigade Garments"]);
  });
  it("flags weak guesses", () => {
    const weak = readResume("Curriculum Vitae\n\nMr Ravi Kumar\nRavi Kumar\nI have been employed with Acme Textiles.\nravi@a.example, ravi@b.example\n9845012345 / 9845099999");
    expect(weak.unsure).toEqual(expect.arrayContaining(["email", "phone", "currentCompany"]));
    expect(weak.fields.currentCompany).toBe("Acme Textiles");
  });
  it("returns nothing, not an error, for an empty or heading-less resume", () => {
    const e = readResume("");
    expect(e.fields.name).toBeNull();
    expect([e.skills, e.education, e.employers]).toEqual([[], [], []]);
  });
});

describe("sections", () => {
  it("finds degrees when there is no education heading", () => {
    expect(extractEducation(["Worked at Acme", "Qualified: MBA (Finance) and B.Com from Pune"])).toEqual(["MBA", "B.Com"]);
  });
  it("reads an inline skills line", () => {
    expect(extractSkills(["Skills: Tally, GST, Excel", "Experience", "x"])).toEqual(["Tally", "GST", "Excel"]);
  });
  it("stops a section at the next heading", () => {
    expect(extractSkills(["Skills", "Tally", "Education", "B.Com"])).toEqual(["Tally"]);
  });
  it("ignores lines that are not companies", () => {
    expect(extractEmployers(["Experience", "Responsibilities: filing returns 2019", "Managed a team of five"], null)).toEqual([]);
  });
});

describe("parseLines", () => {
  it("keeps commas inside an entry and drops blanks and repeats", async () => {
    const { parseLines } = await import("./sections");
    expect(parseLines("M.Com, Bangalore University, 2012\n\n  M.Com,  Bangalore University, 2012 \nB.Com", 8)).toEqual(["M.Com, Bangalore University, 2012", "B.Com"]);
    expect(parseLines("a\nb\nc", 2)).toEqual(["a", "b"]);
  });
});

describe("upload keys and links", () => {
  it("only accepts this consultancy's own resume folder with a random id and a known extension", async () => {
    const { uploadKeyPattern } = await import("@/lib/services/resume-intake");
    const ok = "cabc123/resumes/0b0e3a52-1c4d-4c1a-9f3e-5d2a7b8c9d01.pdf";
    expect(uploadKeyPattern("cabc123").test(ok)).toBe(true);
    expect(uploadKeyPattern("cabc123").test(ok.replace(".pdf", ".docx"))).toBe(true);
    for (const bad of ["cother/resumes/0b0e3a52-1c4d-4c1a-9f3e-5d2a7b8c9d01.pdf", "cabc123/resumes/../x.pdf", "cabc123/resumes/0b0e3a52-1c4d-4c1a-9f3e-5d2a7b8c9d01.exe", "cabc123/resumes/0b0e3a52-1c4d-4c1a-9f3e-5d2a7b8c9d01.pdf/../../y", "cabc123/other/0b0e3a52-1c4d-4c1a-9f3e-5d2a7b8c9d01.pdf", "/cabc123/resumes/0b0e3a52-1c4d-4c1a-9f3e-5d2a7b8c9d01.pdf"]) expect(uploadKeyPattern("cabc123").test(bad), bad).toBe(false);
  });
  it("only web addresses are safe to link to", async () => {
    const { isWebUrl } = await import("./file");
    expect(isWebUrl("https://drive.example.com/a.pdf")).toBe(true);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "JAVASCRIPT:1", "ftp://x.example", "//evil.example", "https://a b.example", "", null, undefined]) expect(isWebUrl(bad as string), String(bad)).toBe(false);
  });
});
