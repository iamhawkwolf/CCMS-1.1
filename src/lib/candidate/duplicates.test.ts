import { describe, expect, it } from "vitest";
import { duplicateGroups, planMerge, sharedRequisitions, type DupeRow, type MergeSide } from "./duplicates";

const row = (id: string, o: Partial<DupeRow> = {}): DupeRow => ({ id, name: `Person ${id}`, phoneKey: null, emailKey: null, currentCompany: null, ...o });

describe("duplicateGroups", () => {
  it("finds the same phone, email, or name at the same company", () => {
    const g = duplicateGroups([
      row("a", { phoneKey: "9845012345" }), row("b", { phoneKey: "9845012345" }),
      row("c", { emailKey: "x@y.in" }), row("d", { emailKey: "x@y.in" }),
      row("e", { name: "Ravi Kumar", currentCompany: "Acme Ltd." }), row("f", { name: "RAVI  KUMAR", currentCompany: "acme ltd" }),
      row("z"),
    ]);
    expect(g.map((x) => [...x.ids].sort())).toEqual([["a", "b"], ["c", "d"], ["e", "f"]]);
    expect(g.find((x) => x.ids.includes("a"))!.reasons).toEqual(["same phone number"]);
    expect(g.find((x) => x.ids.includes("e"))!.reasons).toEqual(["same name and company"]);
  });
  it("chains records into one group, biggest first", () => {
    const g = duplicateGroups([row("a", { phoneKey: "1111111111" }), row("b", { phoneKey: "1111111111", emailKey: "e@e.in" }), row("c", { emailKey: "e@e.in" }), row("x", { phoneKey: "2" }), row("y", { phoneKey: "2" })]);
    expect(g).toHaveLength(2);
    expect([...g[0]!.ids].sort()).toEqual(["a", "b", "c"]);
    expect(g[0]!.reasons).toEqual(["same phone number", "same email address"]);
  });
  it("does not group people with no keys, or the same name with no company", () => {
    expect(duplicateGroups([row("a", { name: "Same Name" }), row("b", { name: "Same Name" })])).toEqual([]);
    expect(duplicateGroups([])).toEqual([]);
  });
});

const side = (o: Partial<MergeSide> = {}): MergeSide => ({ id: "t", name: "T", phone: null, email: null, currentCompany: null, location: null, experienceYears: null, currentCtc: null, expectedCtc: null, noticeDays: null, skills: [], tags: [], consentAt: null, consentMethod: null, doNotSubmit: false, doNotSubmitReason: null, ...o });

describe("planMerge", () => {
  it("fills blanks from the other record and never overwrites the kept one", () => {
    const p = planMerge(side({ phone: "111", location: "Pune" }), side({ id: "s", phone: "222", email: "s@x.in", location: "Goa", expectedCtc: 5 }));
    expect(p.details).toEqual({ email: "s@x.in", expectedCtc: 5 });
  });
  it("combines skills and tags", () => {
    const p = planMerge(side({ skills: ["Tally"], tags: ["a"] }), side({ skills: ["tally", "GST"], tags: ["a", "b"] }));
    expect(p.details).toEqual({ skills: ["Tally", "GST"], tags: ["a", "b"] });
  });
  it("a do-not-submit flag on either record survives; consent is carried across when the kept one has none", () => {
    const p = planMerge(side(), side({ doNotSubmit: true, doNotSubmitReason: "blacklisted", consentAt: new Date() }));
    expect(p.doNotSubmit).toEqual({ value: true, reason: "blacklisted" });
    expect(p.consentFromSource).toBe(true);
    expect(planMerge(side({ doNotSubmit: true }), side()).doNotSubmit).toBeNull();
    expect(planMerge(side({ consentAt: new Date() }), side({ consentAt: new Date() })).consentFromSource).toBe(false);
  });
});

describe("sharedRequisitions", () => {
  it("lists requisitions both records are on", () => {
    expect(sharedRequisitions(["r1", "r2"], ["r2", "r3", "r2"])).toEqual(["r2"]);
    expect(sharedRequisitions([], ["r1"])).toEqual([]);
  });
});
