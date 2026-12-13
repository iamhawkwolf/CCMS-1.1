import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ offer: null as null | Record<string, unknown>, claims: 0, audits: [] as unknown[] }));
vi.mock("@/lib/db", () => ({
  db: {
    offer: {
      findFirst: vi.fn(async () => h.offer),
      updateMany: vi.fn(async () => ({ count: h.claims })),
    },
    auditLog: { create: vi.fn(async (a: unknown) => { h.audits.push(a); return a; }) },
  },
}));
vi.mock("@/lib/notify", () => ({ queueSafely: vi.fn(async () => undefined) }));

import { recordAcceptance } from "./offer";

const A = { consultancyId: "c1", plan: "GROWTH" as const, userId: "u1", name: "Santhosh" };
const future = new Date(Date.now() + 5 * 86_400_000);

describe("recordAcceptance", () => {
  beforeEach(() => { h.offer = { id: "o1", status: "SENT", validUntil: future }; h.claims = 1; h.audits = []; });

  it("marks a sent offer accepted and writes an audit entry", async () => {
    expect((await recordAcceptance(A, "o1", "WhatsApp")).ok).toBe(true);
    expect(h.audits).toHaveLength(1);
  });
  it("refuses an offer that was not sent", async () => {
    h.offer = { id: "o1", status: "DRAFT", validUntil: future };
    const r = await recordAcceptance(A, "o1", "phone");
    expect(!r.ok && r.error).toMatch(/sent to the candidate/);
    expect(h.audits).toHaveLength(0);
  });
  it("refuses once the last day to accept has passed", async () => {
    h.offer = { id: "o1", status: "SENT", validUntil: new Date("2020-01-01") };
    expect((await recordAcceptance(A, "o1", "phone")).ok).toBe(false);
  });
  it("refuses when someone else changed the offer first", async () => {
    h.claims = 0;
    expect((await recordAcceptance(A, "o1", "phone")).ok).toBe(false);
  });
  it("says so when the offer is not found", async () => {
    h.offer = null;
    expect((await recordAcceptance(A, "x", "phone")).ok).toBe(false);
  });
});
