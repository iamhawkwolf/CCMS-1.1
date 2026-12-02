import { describe, expect, it } from "vitest";
import { setupProgress, setupSteps, type SetupFacts } from "./setup";

const empty: SetupFacts = { gstin: null, state: null, address: null, bankAccountNo: null, upiId: null, logoKey: null, clientCount: 0, teammates: 0 };

describe("setupSteps", () => {
  it("starts with nothing done", () => {
    const p = setupProgress(setupSteps(empty));
    expect(p).toEqual({ done: 0, total: 5, complete: false });
  });
  it("needs GSTIN, state and address together for the business step", () => {
    expect(setupSteps({ ...empty, gstin: "x", state: "KA" }).find((s) => s.key === "business")!.done).toBe(false);
    expect(setupSteps({ ...empty, gstin: "x", state: "KA", address: "a" }).find((s) => s.key === "business")!.done).toBe(true);
  });
  it("counts UPI alone as payment details", () => {
    expect(setupSteps({ ...empty, upiId: "a@b" }).find((s) => s.key === "payment")!.done).toBe(true);
  });
  it("is complete when every step is done", () => {
    const all = { gstin: "x", state: "KA", address: "a", bankAccountNo: "1", upiId: null, logoKey: "k", clientCount: 2, teammates: 1 };
    expect(setupProgress(setupSteps(all))).toEqual({ done: 5, total: 5, complete: true });
  });
});
