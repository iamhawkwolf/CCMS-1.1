import { describe, expect, it } from "vitest";
import { generateComplianceTasks, rulesFor, type ClientRegistrations } from "./generate";

const client: ClientRegistrations = { id: "c1", state: "KA", pf: true, esi: true, pt: true, tds: true, lwf: false };
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("rulesFor", () => {
  it("only returns rules for registrations the client has", () => {
    const kinds = rulesFor({ ...client, esi: false, tds: false }).map((r) => r.kind).sort();
    expect(kinds).toEqual(["PF", "PT"]);
  });
  it("prefers the state rule over the generic one", () => {
    const pt = rulesFor(client).filter((r) => r.kind === "PT");
    expect(pt).toHaveLength(1);
    expect(pt[0]?.state).toBe("KA");
  });
  it("returns nothing for a state with no PT rule yet", () => {
    expect(rulesFor({ ...client, state: "KL" }).some((r) => r.kind === "PT")).toBe(false);
  });
});

describe("generateComplianceTasks", () => {
  it("puts October filings on the 15th of November", () => {
    const tasks = generateComplianceTasks(client, new Date("2026-11-01"), new Date("2026-11-30"));
    const pf = tasks.find((t) => t.kind === "PF");
    expect(pf && iso(pf.dueDate)).toBe("2026-11-15");
    expect(pf?.period).toBe("2026-10");
    const tds = tasks.find((t) => t.kind === "TDS");
    expect(tds && iso(tds.dueDate)).toBe("2026-11-07");
  });

  it("handles the December to January rollover", () => {
    const tasks = generateComplianceTasks(client, new Date("2027-01-01"), new Date("2027-01-31"));
    const pf = tasks.find((t) => t.kind === "PF");
    expect(pf && iso(pf.dueDate)).toBe("2027-01-15");
    expect(pf?.period).toBe("2026-12");
  });

  it("is idempotent: same inputs give the same keys with no duplicates", () => {
    const a = generateComplianceTasks(client, new Date("2026-11-01"), new Date("2027-02-28"));
    const keys = a.map((t) => t.sourceKey);
    expect(new Set(keys).size).toBe(keys.length);
    const b = generateComplianceTasks(client, new Date("2026-11-01"), new Date("2027-02-28"));
    expect(b.map((t) => t.sourceKey)).toEqual(keys);
  });

  it("generates yearly LWF only when registered", () => {
    const none = generateComplianceTasks(client, new Date("2027-01-01"), new Date("2027-01-31")).filter((t) => t.kind === "LWF");
    expect(none).toHaveLength(0);
    const lwf = generateComplianceTasks({ ...client, lwf: true }, new Date("2027-01-01"), new Date("2027-01-31")).filter((t) => t.kind === "LWF");
    expect(lwf).toHaveLength(1);
    expect(iso(lwf[0]!.dueDate)).toBe("2027-01-15");
  });

  it("handles month-end rules in February", () => {
    const mh = { ...client, state: "MH" };
    const t = generateComplianceTasks(mh, new Date("2027-02-01"), new Date("2027-02-28")).find((x) => x.kind === "PT");
    expect(t && iso(t.dueDate)).toBe("2027-02-28");
  });

  it("flags unverified rules", () => {
    expect(generateComplianceTasks(client, new Date("2026-11-01"), new Date("2026-11-30")).every((t) => t.verified === false)).toBe(true);
  });
});

// ---- T20: versions, effective-from dates, new kinds and keeping future tasks in step ----

import { planRefresh } from "./generate";
import type { ComplianceRule } from "./rules";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const pfOld: ComplianceRule = { id: "old", kind: "PF", state: "*", title: "PF", frequency: { type: "MONTHLY", dayOfNextMonth: 15 }, verified: true };
const pfNew: ComplianceRule = { id: "new", kind: "PF", state: "*", title: "PF", frequency: { type: "MONTHLY", dayOfNextMonth: 20 }, effectiveFrom: d("2027-01-01"), verified: true };
const onlyPf: ClientRegistrations = { id: "c1", state: "KA", pf: true, esi: false, pt: false, tds: false, lwf: false };

describe("rule versions", () => {
  it("uses the old date before the new rule starts and the new date after", () => {
    const t = generateComplianceTasks(onlyPf, d("2026-11-01"), d("2027-03-31"), [pfOld, pfNew]);
    const due = Object.fromEntries(t.map((x) => [x.period, iso(x.dueDate)]));
    expect(due["2026-10"]).toBe("2026-11-15");
    expect(due["2026-11"]).toBe("2026-12-15");
    expect(due["2026-12"]).toBe("2027-01-20"); // falls due after the new rule starts
    expect(due["2027-01"]).toBe("2027-02-20");
  });
  it("never makes two tasks for one filing, and the later version wins when both claim it", () => {
    const late: ComplianceRule = { ...pfNew, id: "late", effectiveFrom: d("2027-01-18") };
    const t = generateComplianceTasks(onlyPf, d("2027-01-01"), d("2027-01-31"), [pfOld, late]).filter((x) => x.period === "2026-12");
    expect(t).toHaveLength(1);
    expect(iso(t[0]!.dueDate)).toBe("2027-01-20");
    expect(t[0]!.ruleId).toBe("late");
  });
  it("makes nothing before a rule's first effective date", () => {
    const future: ComplianceRule = { ...pfNew, effectiveFrom: d("2027-06-01") };
    expect(generateComplianceTasks(onlyPf, d("2026-11-01"), d("2027-03-31"), [future])).toHaveLength(0);
  });
  it("lets a state rule replace the all-states rule of the same kind", () => {
    const ka: ComplianceRule = { ...pfOld, id: "ka", state: "KA", frequency: { type: "MONTHLY", dayOfNextMonth: 25 } };
    const t = generateComplianceTasks(onlyPf, d("2026-11-01"), d("2026-11-30"), [pfOld, ka]);
    expect(iso(t[0]!.dueDate)).toBe("2026-11-25");
  });
});

describe("more kinds of rule", () => {
  it("makes quarterly TDS returns with their own key", () => {
    const t = generateComplianceTasks({ ...onlyPf, pf: false, tds: true }, d("2026-10-01"), d("2027-06-30")).filter((x) => x.sourceKey.includes("TDS_RETURN"));
    expect(t.map((x) => iso(x.dueDate))).toEqual(["2026-10-31", "2027-01-31", "2027-05-31"]);
    expect(new Set(t.map((x) => x.sourceKey)).size).toBe(3);
  });
  it("keeps the old key shape for ordinary rules, so existing tasks still match", () => {
    expect(generateComplianceTasks(onlyPf, d("2026-11-01"), d("2026-11-30"))[0]!.sourceKey).toBe("c1:PF:2026-10");
  });
  it("makes bonus and minimum wage reminders only when switched on", () => {
    expect(generateComplianceTasks(onlyPf, d("2026-04-01"), d("2026-12-31")).some((t) => t.kind === "BONUS" || t.kind === "MINWAGE")).toBe(false);
    const on = generateComplianceTasks({ ...onlyPf, bonus: true, minWage: true }, d("2026-04-01"), d("2026-12-31"));
    expect(on.filter((t) => t.kind === "BONUS").map((t) => iso(t.dueDate))).toEqual(["2026-11-30"]);
    expect(on.filter((t) => t.kind === "MINWAGE").map((t) => iso(t.dueDate))).toEqual(["2026-04-01", "2026-10-01"]);
  });
  it("gives a Karnataka client the right filings and dates (T20 done-when)", () => {
    const ka: ClientRegistrations = { id: "k", state: "KA", pf: true, esi: true, pt: true, tds: true, lwf: true };
    const t = generateComplianceTasks(ka, d("2026-12-01"), d("2027-01-31"));
    const find = (kind: string, period: string) => iso(t.find((x) => x.kind === kind && x.period === period)!.dueDate);
    expect(find("PF", "2026-11")).toBe("2026-12-15");
    expect(find("ESI", "2026-11")).toBe("2026-12-15");
    expect(find("TDS", "2026-11")).toBe("2026-12-07");
    expect(find("PT", "2026-11")).toBe("2026-12-20");
    expect(find("LWF", "2027")).toBe("2027-01-15");
  });
});

describe("planRefresh", () => {
  const today = d("2026-12-10");
  const gen = (key: string, due: string, title = "PF: 2026-11") => ({ kind: "PF" as const, title, sourceKey: key, period: "x", dueDate: d(due), verified: true });
  const ex = (key: string, due: string, status = "TODO", title = "PF: 2026-11") => ({ id: `id-${key}`, sourceKey: key, dueDate: d(due), title, status });
  it("creates what is missing", () => {
    expect(planRefresh([gen("a", "2026-12-20")], [], today).create).toHaveLength(1);
  });
  it("moves a filing still to come when a rule changed its date, and names the old date", () => {
    const p = planRefresh([gen("a", "2027-01-20")], [ex("a", "2027-01-15")], today);
    expect(p.update).toEqual([{ id: "id-a", sourceKey: "a", dueDate: d("2027-01-20"), title: "PF: 2026-11", was: d("2027-01-15") }]);
  });
  it("leaves filings already due, due today and finished ones alone", () => {
    const p = planRefresh([gen("a", "2026-12-20"), gen("b", "2026-12-20"), gen("c", "2026-12-20")], [ex("a", "2026-12-05"), ex("b", "2027-01-15", "DONE"), ex("c", "2026-12-10")], today);
    expect(p.update.map((u) => u.id)).toEqual(["id-c"]); // due today is still to come; due yesterday and done are history
  });
  it("changes nothing when nothing changed", () => {
    const p = planRefresh([gen("a", "2027-01-15")], [ex("a", "2027-01-15")], today);
    expect(p).toEqual({ create: [], update: [] });
  });
});
