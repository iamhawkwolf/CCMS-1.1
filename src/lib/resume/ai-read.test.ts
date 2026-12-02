import { describe, expect, it } from "vitest";
import { aiReadResume, cleanAiResume, RESUME_TOOL } from "./ai-read";
import { readFile } from "@/lib/services/resume-intake";

const cfg = { apiKey: "k", model: "m", base: "https://api.test" };
const answer = (input: unknown): typeof fetch => (async () => new Response(JSON.stringify({ content: [{ type: "tool_use", name: RESUME_TOOL.name, input }] }), { status: 200 })) as unknown as typeof fetch;

const full = {
  name: "Anita Sharma", email: "Anita.Sharma@Mail.Example", phone: "+91 98450-12345", location: "Bengaluru, Karnataka", currentTitle: "Senior Payroll Executive", currentCompany: "Prime Payroll Services",
  experienceYears: 7, currentCtc: 600000, expectedCtc: 750000, noticeDays: 60, summary: "Payroll professional.", skills: ["Payroll", "TDS", "payroll"], education: ["B.Com, Bangalore University, 2016"],
  employers: ["Prime Payroll Services", "Orbit Staffing"], experience: ["Prime Payroll Services: Senior Payroll Executive (2021 to present)", "Orbit Staffing: Associate (2017 to 2021)"], certifications: ["Payroll Management, NIPM"],
};

describe("AI resume reader", () => {
  it("cleans the answer: types, case, duplicates and junk values", () => {
    const r = cleanAiResume({ ...full, email: "not an email", experienceYears: -3, noticeDays: "30", surprise: "x" })!;
    expect(r.email).toBeNull();
    expect(r.experienceYears).toBeNull();
    expect(r.noticeDays).toBeNull();
    expect(r.phone).toBe("+919845012345");
    expect(r.skills).toEqual(["Payroll", "TDS"]);
    expect(Object.keys(r)).not.toContain("surprise");
    expect(cleanAiResume("nope")).toBeNull();
  });

  it("sends the PDF and forces the tool, and returns the cleaned reading", async () => {
    let body: { tool_choice?: unknown; messages?: Array<{ content: Array<{ type: string }> }> } = {};
    const f = (async (_u: unknown, init: RequestInit) => { body = JSON.parse(String(init.body)); return answer(full)(_u as string); }) as unknown as typeof fetch;
    const r = await aiReadResume({ pdf: Buffer.from("%PDF-1.7 x") }, cfg, f);
    expect(r.ok && r.resume.email).toBe("anita.sharma@mail.example");
    expect(body.tool_choice).toEqual({ type: "tool", name: "record_resume" });
    expect(body.messages![0]!.content[0]!.type).toBe("document");
  });

  it("fails softly on an error, a refusal to call the tool, or a network failure", async () => {
    expect((await aiReadResume({ text: "x" }, cfg, (async () => new Response("no", { status: 500 })) as unknown as typeof fetch)).ok).toBe(false);
    expect((await aiReadResume({ text: "x" }, cfg, (async () => new Response(JSON.stringify({ content: [{ type: "text", text: "hi" }] }))) as unknown as typeof fetch)).ok).toBe(false);
    expect((await aiReadResume({ text: "x" }, cfg, (async () => { throw new Error("down"); }) as unknown as typeof fetch)).ok).toBe(false);
  });

  it("is used by the intake when switched on, and never for a client's own storage", async () => {
    const old = { ...process.env };
    process.env.OCR_PROVIDER = "claude"; process.env.ANTHROPIC_API_KEY = "k";
    try {
      const buf = Buffer.from("%PDF-1.7 minimal");
      const on = await readFile(buf, "pdf", true, answer(full));
      expect(on.extracted).toMatchObject({ name: "Anita Sharma", location: "Bengaluru, Karnataka", currentTitle: "Senior Payroll Executive" });
      expect((on.extracted as { employers: string[] }).employers).toEqual(["Orbit Staffing"]);
      let called = false;
      const off = await readFile(buf, "pdf", false, (async () => { called = true; return answer(full)(""); }) as unknown as typeof fetch);
      expect(called).toBe(false);
      expect(off.confidence).not.toMatchObject({ reader: "ai" });
    } finally {
      process.env.OCR_PROVIDER = old.OCR_PROVIDER; process.env.ANTHROPIC_API_KEY = old.ANTHROPIC_API_KEY;
      if (old.OCR_PROVIDER === undefined) delete process.env.OCR_PROVIDER;
      if (old.ANTHROPIC_API_KEY === undefined) delete process.env.ANTHROPIC_API_KEY;
    }
  });
});

import { aiReaderName, geminiReadResume, geminiConfig } from "./ai-read";

describe("Gemini reader (free key)", () => {
  const gem = { apiKey: "g", model: "gemini-test", base: "https://gem.test" };
  const reply = (obj: unknown): typeof fetch => (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200 })) as unknown as typeof fetch;

  it("is chosen only when a key is set, and Claude wins when both are", () => {
    expect(aiReaderName({})).toBeNull();
    expect(aiReaderName({ GEMINI_API_KEY: "g" })).toBe("gemini");
    expect(aiReaderName({ GEMINI_API_KEY: "g", OCR_PROVIDER: "claude", ANTHROPIC_API_KEY: "k" })).toBe("claude");
    expect(geminiConfig({})).toBeNull();
  });

  it("sends the PDF with the key in a header (not the address) and cleans the JSON answer", async () => {
    let url = "", headers: Record<string, string> = {}, body: { contents?: Array<{ parts: Array<Record<string, unknown>> }>; generationConfig?: { responseMimeType?: string } } = {};
    const f = (async (u: string, init: RequestInit) => { url = u; headers = init.headers as Record<string, string>; body = JSON.parse(String(init.body)); return reply(full)(u); }) as unknown as typeof fetch;
    const r = await geminiReadResume({ pdf: Buffer.from("%PDF-1.7 x") }, gem, f);
    expect(r.ok && r.resume.currentTitle).toBe("Senior Payroll Executive");
    expect(url).toBe("https://gem.test/v1beta/models/gemini-test:generateContent");
    expect(url).not.toContain("key=");
    expect(headers["x-goog-api-key"]).toBe("g");
    expect(body.generationConfig?.responseMimeType).toBe("application/json");
    expect(body.contents![0]!.parts[0]).toHaveProperty("inline_data");
  });

  it("fails softly on bad JSON or an error status", async () => {
    expect((await geminiReadResume({ text: "x" }, gem, (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "not json" }] } }] }))) as unknown as typeof fetch)).ok).toBe(false);
    expect((await geminiReadResume({ text: "x" }, gem, (async () => new Response("", { status: 429 })) as unknown as typeof fetch)).ok).toBe(false);
  });
});
