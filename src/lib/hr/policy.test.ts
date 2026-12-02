import { describe, expect, it } from "vitest";
import { parseBlocks } from "@/lib/docs/blocks";
import { ACK_LABEL, DRAFT_NOTICE, resolveAuto, strayMarks, REVIEW_NEEDED, ackState, ackSummary, canRemind, checkAckName, checkBody, checkHandbook, checkValues, defaultValues, fillPolicy, handbookText, membersToText, parseEffective, parseMembers, poshCheck, reportDue, reportReminder, reviewState, withDraftNotice, type PoshMember } from "./policy";
import { POLICY_TEMPLATES, templateByKey } from "./policy-templates";

const d = (s: string): Date => new Date(`${s}T00:00:00.000Z`);
const today = d("2026-12-02");

describe("starter templates", () => {
  it("has the seven policies the plan names, each marked as needing legal review", () => {
    expect(POLICY_TEMPLATES.map((t) => t.key)).toEqual(["leave", "conduct", "posh", "harassment", "wfh", "expense", "disciplinary"]);
    for (const t of POLICY_TEMPLATES) {
      expect(t.reviewedOn).toBeNull();
      expect(reviewState(t.reviewedOn, today).label).toBe(REVIEW_NEEDED);
    }
  });
  it("fills with its own defaults, leaves no field unfilled, and lays out as blocks", () => {
    for (const t of POLICY_TEMPLATES) {
      const v = checkValues(t.fields, { ...defaultValues(t), ...(t.key === "posh" ? { presiding: "Meera Rao", contact: "icc@acme.example" } : {}) });
      expect(v.ok, t.key).toBe(true);
      if (!v.ok) continue;
      const out = fillPolicy(t.body, t.fields, v.values, { company: "Acme Textiles", effective: d("2027-01-01"), version: 1 });
      expect(out.unknown, t.key).toEqual([]);
      expect(out.text).not.toMatch(/\{\{|\}\}/);
      expect(out.text).toContain("Acme Textiles");
      expect(parseBlocks(out.text).filter((b) => b.type === "heading").length).toBeGreaterThan(2);
    }
  });
  it("uses every field it declares, and only fields it declares", () => {
    for (const t of POLICY_TEMPLATES) {
      const used = new Set([...t.body.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!));
      for (const f of t.fields) expect(used.has(f.key), `${t.key}.${f.key}`).toBe(true);
      for (const u of used) expect([...t.fields.map((f) => f.key), "company", "effective", "version"], `${t.key}.${u}`).toContain(u);
    }
  });
});

describe("legal review state", () => {
  it("needs review with no date, is ok within a year and due after", () => {
    expect(reviewState(null, today).state).toBe("needed");
    expect(reviewState("not a date", today).state).toBe("needed");
    expect(reviewState("2026-03-10", today).state).toBe("ok");
    expect(reviewState("2025-12-01", today).state).toBe("due");
  });
  it("heads unchecked wording with a draft notice in the PDF text", () => {
    expect(withDraftNotice("Body", false)).toContain(DRAFT_NOTICE);
    expect(withDraftNotice("Body", true)).toBe("Body");
    expect(parseBlocks(withDraftNotice("Body", false))[0]).toMatchObject({ type: "para", align: "center" });
  });
});

describe("filling", () => {
  const t = templateByKey("leave")!;
  it("checks numbers and required fields", () => {
    const base = defaultValues(t);
    expect(checkValues(t.fields, { ...base, casual: "-1" }).ok).toBe(false);
    expect(checkValues(t.fields, { ...base, casual: "twelve" }).ok).toBe(false);
    expect(checkValues(t.fields, { ...base, contact: "" }).ok).toBe(false);
    const ok = checkValues(t.fields, { ...base, casual: "12.5", bogus: "x" });
    expect(ok.ok && ok.values.casual).toBe("12.5");
    expect(ok.ok && "bogus" in ok.values).toBe(false);
  });
  it("never reads a typed value as a field or as layout", () => {
    const v = checkValues(t.fields, { ...defaultValues(t), contact: "{{company}} **boss** | x" });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const out = fillPolicy(t.body, t.fields, v.values, { company: "Acme", effective: d("2027-01-01"), version: 2 });
    expect(out.text).toContain("{ {company} } \\*\\*boss\\*\\* \\| x");
    expect(out.text).toContain("version 2");
  });
  it("reports a field the template does not know", () => {
    expect(fillPolicy("Hello {{nope}}", [], {}, { company: "A", effective: d("2027-01-01"), version: 1 }).unknown).toEqual(["nope"]);
  });
  it("limits the effective date and the text length", () => {
    expect(parseEffective("2027-01-01", today).ok).toBe(true);
    expect(parseEffective("2031-01-01", today).ok).toBe(false);
    expect(parseEffective("2019-01-01", today).ok).toBe(false);
    expect(parseEffective("", today).ok).toBe(false);
    expect(checkBody("short")).not.toBeNull();
    expect(checkBody("x".repeat(70_000))).toContain("too long");
    expect(checkBody("A proper paragraph of policy text.")).toBeNull();
  });
});

describe("handbook", () => {
  const items = [
    { policyId: "p1", versionId: "v1", title: "Leave Policy", version: 2, effectiveFrom: "2027-01-01", body: "## 1. Leave\nText", reviewed: true },
    { policyId: "p2", versionId: "v2", title: "Code of Conduct", version: 1, effectiveFrom: "2027-01-01", body: "## 1. Standard\nText", reviewed: false },
  ];
  it("makes a contents list and starts each policy on a new page", () => {
    const text = handbookText({ company: "Acme Textiles", intro: "Welcome.", effective: d("2027-01-01"), version: 1, items });
    const blocks = parseBlocks(text);
    expect(text).toContain("1. Leave Policy (version 2, effective");
    expect(text).toContain("2. Code of Conduct");
    expect(blocks.filter((b) => b.type === "pagebreak")).toHaveLength(2);
    expect(blocks.filter((b) => b.type === "heading" && b.level === 1)).toHaveLength(2);
  });
  it("checks the name, the choice and the introduction", () => {
    expect(checkHandbook([], "Handbook", "")).toContain("at least one");
    expect(checkHandbook([1], "ab", "")).toContain("name");
    expect(checkHandbook([1], "Handbook", "x".repeat(4000))).toContain("introduction");
    expect(checkHandbook([1], "Handbook", "")).toBeNull();
  });
});

describe("acknowledgements", () => {
  const none = { acknowledgedAt: null, openedAt: null, sentAt: null };
  it("names where each person stands and totals them", () => {
    expect(ackState(none)).toBe("NOT_SENT");
    expect(ackState({ ...none, sentAt: today })).toBe("SENT");
    expect(ackState({ ...none, sentAt: today, openedAt: today })).toBe("OPENED");
    expect(ackState({ sentAt: today, openedAt: today, acknowledgedAt: today })).toBe("ACKNOWLEDGED");
    expect(ACK_LABEL.OPENED).toContain("not acknowledged");
    expect(ackSummary([{ ...none, acknowledgedAt: today }, none, none])).toEqual({ total: 3, done: 1, waiting: 2, percent: 33 });
    expect(ackSummary([]).percent).toBe(0);
  });
  it("reminds every two days, five times at most, and not after acknowledging", () => {
    const now = d("2026-12-10");
    expect(canRemind({ acknowledgedAt: null, lastRemindedAt: null, remindCount: 0 }, now)).toBe(true);
    expect(canRemind({ acknowledgedAt: null, lastRemindedAt: d("2026-12-09"), remindCount: 1 }, now)).toBe(false);
    expect(canRemind({ acknowledgedAt: null, lastRemindedAt: d("2026-12-08"), remindCount: 1 }, now)).toBe(true);
    expect(canRemind({ acknowledgedAt: null, lastRemindedAt: d("2026-11-01"), remindCount: 5 }, now)).toBe(false);
    expect(canRemind({ acknowledgedAt: today, lastRemindedAt: null, remindCount: 0 }, now)).toBe(false);
  });
  it("wants a real name", () => {
    expect(checkAckName("  Priya   Nair ")).toEqual({ ok: true, name: "Priya Nair" });
    expect(checkAckName("P").ok).toBe(false);
    expect(checkAckName("<script>").ok).toBe(false);
  });
});

describe("POSH committee", () => {
  const good: PoshMember[] = [
    { name: "Meera Rao", role: "PRESIDING", woman: true, contact: "9845000001", termEndsOn: "2029-03-31" },
    { name: "Karan Shah", role: "MEMBER", woman: false, contact: "", termEndsOn: null },
    { name: "Divya Menon", role: "MEMBER", woman: true, contact: "", termEndsOn: null },
    { name: "Asha Trust", role: "EXTERNAL", woman: true, contact: "", termEndsOn: null },
  ];
  it("reads the member lines and prints them back", () => {
    const r = parseMembers("Meera Rao | presiding | woman | 9845000001 | 2029-03-31\nKaran Shah | member | man");
    expect(r.ok && r.members[0]).toEqual({ name: "Meera Rao", role: "PRESIDING", woman: true, contact: "9845000001", termEndsOn: "2029-03-31" });
    expect(r.ok && r.members[1]).toMatchObject({ role: "MEMBER", woman: false, termEndsOn: null });
    expect(parseMembers("Meera | chief | woman").ok).toBe(false);
    expect(parseMembers("Meera | member").ok).toBe(false);
    expect(parseMembers("Meera | member | woman | x | soon").ok).toBe(false);
    const again = parseMembers(membersToText(good));
    expect(again.ok && again.members).toEqual(good);
  });
  it("passes a sound committee and says what is wrong with others", () => {
    expect(poshCheck(good, today, 40)).toEqual([]);
    expect(poshCheck([], today)[0]!.message).toContain("No committee");
    expect(poshCheck(good.filter((m) => m.role !== "EXTERNAL"), today).some((n) => n.message.includes("external"))).toBe(true);
    expect(poshCheck(good.map((m) => (m.role === "PRESIDING" ? { ...m, woman: false } : m)), today).some((n) => n.message.includes("Presiding Officer should be a woman"))).toBe(true);
    expect(poshCheck(good.map((m) => ({ ...m, woman: m.role === "PRESIDING" })), today).some((n) => n.message.includes("half"))).toBe(true);
    expect(poshCheck(good.map((m) => (m.name === "Karan Shah" ? { ...m, termEndsOn: "2026-10-01" } : m)), today).some((n) => n.level === "problem" && n.message.includes("ended"))).toBe(true);
    expect(poshCheck(good.map((m) => (m.name === "Karan Shah" ? { ...m, termEndsOn: "2027-01-15" } : m)), today).some((n) => n.level === "watch")).toBe(true);
    expect(poshCheck(good, today, 6)[0]!.message).toContain("10 or more");
  });
});

describe("POSH annual report", () => {
  it("is due by 31 January of the next year", () => {
    expect(reportDue(d("2026-12-02"), [], d("2020-01-01"))).toMatchObject({ year: 2025, status: "overdue" });
    expect(reportDue(d("2026-12-02"), [2025], d("2020-01-01"))).toMatchObject({ year: 2026, status: "not_yet_due", daysLeft: 60 });
    expect(reportDue(d("2026-12-20"), [2025], d("2020-01-01"))).toMatchObject({ year: 2026, status: "due_soon" });
    expect(reportDue(d("2026-06-01"), [2025], d("2020-01-01"))).toMatchObject({ year: 2026, status: "not_yet_due" });
    expect(reportDue(d("2027-01-10"), [2025, 2026], d("2020-01-01"))).toMatchObject({ year: 2027, status: "not_yet_due" });
  });
  it("does not ask for a year before the committee existed", () => {
    expect(reportDue(d("2026-12-02"), [], d("2026-03-01"))).toMatchObject({ year: 2026 });
  });
  it("reminds on set days only", () => {
    expect(reportReminder(30)?.key).toBe("month");
    expect(reportReminder(0)?.key).toBe("today");
    expect(reportReminder(-7)?.key).toBe("late");
    expect(reportReminder(12)).toBeNull();
  });
});

describe("keeping the automatic marks until the PDF is made", () => {
  const t = templateByKey("leave")!;
  const stored = fillPolicy(t.body, t.fields, defaultValues(t), null);
  it("leaves company, effective and version as marks when stored", () => {
    expect(stored.unknown).toEqual([]);
    expect(stored.text).toContain("{{company}}");
    expect(stored.text).toContain("{{version}}");
    expect(strayMarks(stored.text)).toEqual([]);
  });
  it("fills them for each version's own PDF, and flags any other mark in edited text", () => {
    const v3 = resolveAuto(stored.text, { company: "Acme Textiles", effective: d("2027-04-01"), version: 3 });
    expect(v3).toContain("version 3");
    expect(v3).toContain("1 April 2027");
    expect(v3).not.toContain("{{");
    expect(strayMarks("Hello {{oops}} and {{ company }} and {{version}}")).toEqual(["oops"]);
  });
});

describe("the PDFs", () => {
  const brand = { name: "Acme HR Advisors", address: "1 MG Road, Bengaluru", contact: "hr@acme.example", color: null };
  it("renders every starter policy and a handbook with no warnings, and the draft line when unchecked", async () => {
    const { renderPdf } = await import("@/lib/docs/pdf");
    const items = [];
    for (const t of POLICY_TEMPLATES) {
      const v = checkValues(t.fields, { ...defaultValues(t), presiding: "Meera Rao", contact: t.key === "posh" ? "icc@acme.example" : defaultValues(t).contact ?? "" });
      if (!v.ok) throw new Error(t.key);
      const stored = fillPolicy(t.body, t.fields, v.values, null).text;
      const text = withDraftNotice(resolveAuto(stored, { company: "Acme Textiles", effective: d("2027-01-01"), version: 1 }), false);
      const pdf = await renderPdf({ title: t.title, blocks: parseBlocks(text), brand, createdAt: today, ref: "Version 1" });
      expect(pdf.warnings, t.key).toEqual([]);
      expect(pdf.pages).toBeGreaterThan(0);
      items.push({ policyId: t.key, versionId: t.key, title: t.title, version: 1, effectiveFrom: "2027-01-01", body: resolveAuto(stored, { company: "Acme Textiles", effective: d("2027-01-01"), version: 1 }), reviewed: false });
    }
    const book = await renderPdf({ title: "Acme Textiles employee handbook", blocks: parseBlocks(withDraftNotice(handbookText({ company: "Acme Textiles", intro: "Welcome.", effective: d("2027-01-01"), version: 1, items }), false)), brand, createdAt: today, ref: "Version 1" });
    expect(book.warnings).toEqual([]);
    expect(book.pages).toBeGreaterThanOrEqual(items.length + 1);
  });
});
