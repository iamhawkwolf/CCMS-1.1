import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ offer: null as null | Record<string, unknown>, creates: [] as Array<Record<string, unknown>>, updates: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/db", () => ({
  db: {
    offer: { findFirst: vi.fn(async () => h.offer), updateMany: vi.fn(async (a: { data: Record<string, unknown> }) => { if (h.offer && a.data.status) h.offer = { ...h.offer, status: a.data.status }; return { count: 1 }; }) },
    approval: {
      create: vi.fn(async (a: { data: Record<string, unknown> }) => { h.creates.push(a.data); return a.data; }),
      updateMany: vi.fn(async (a: Record<string, unknown>) => { h.updates.push(a); return { count: 1 }; }),
    },
    auditLog: { create: vi.fn(async () => ({})) },
    user: { findMany: vi.fn(async () => []) },
    clientAssignment: { findMany: vi.fn(async () => []) },
    consultancy: { findUniqueOrThrow: vi.fn(async () => ({ name: "Demo HR" })) },
  },
}));
vi.mock("@/lib/notify", () => ({ queueSafely: vi.fn(async () => undefined) }));
vi.mock("@/lib/email/base-url", () => ({ emailBaseUrl: vi.fn(async () => "https://app.example.in") }));

import { clientDecision, sendWithoutApproval, submitForApproval, withdrawOffer } from "./offer";

const A = { consultancyId: "c1", plan: "GROWTH" as const, userId: "u1", name: "Santhosh" };
const future = new Date(Date.now() + 5 * 86_400_000);
const base = (status: string) => ({ id: "o1", status, docId: "d1", designation: "Payroll Executive", validUntil: future, joining: "PENDING", profile: { id: "p1", name: "Anita Desai", email: null, phone: null, requisition: { id: "r1", clientId: "cl1", title: "Payroll", consultancyId: "c1" } } });

describe("offer approval and the client's Approvals list stay together", () => {
  beforeEach(() => { h.offer = base("DRAFT"); h.creates = []; h.updates = []; });

  it("sending an offer for approval creates a linked request for the client", async () => {
    expect((await submitForApproval(A, "o1")).ok).toBe(true);
    expect(h.creates).toHaveLength(1);
    expect(h.creates[0]).toMatchObject({ kind: "OFFER", linkedType: "OFFER", linkedId: "o1", clientId: "cl1", requestedById: "u1" });
    expect(String(h.creates[0]!.title)).toContain("Anita Desai");
    // an older open request for the same offer is closed first
    expect(h.updates[0]).toMatchObject({ data: { status: "CANCELLED" } });
  });

  it("the client approving the offer closes the linked request as approved", async () => {
    h.offer = base("PENDING_APPROVAL");
    expect((await clientDecision(A, "cl1", "o1", "approve", "looks good")).ok).toBe(true);
    expect(h.updates.at(-1)).toMatchObject({ data: { status: "APPROVED", decisionComment: "looks good" } });
  });

  it("asking for changes closes it as changes requested", async () => {
    h.offer = base("PENDING_APPROVAL");
    expect((await clientDecision(A, "cl1", "o1", "changes", "raise the CTC")).ok).toBe(true);
    expect(h.updates.at(-1)).toMatchObject({ data: { status: "CHANGES_REQUESTED" } });
  });

  it("can go straight to the candidate when the client already chose them, and records that the approval was skipped", async () => {
    h.offer = { ...base("DRAFT"), profile: { ...(base("DRAFT").profile as object), email: "anita@x.in" } };
    const r = await sendWithoutApproval(A, "o1");
    expect(r.ok).toBe(true);
    const claims = (await import("@/lib/db")).db.offer.updateMany as unknown as { mock: { calls: Array<[{ data: Record<string, unknown> }]> } };
    const to = claims.mock.calls.map((c) => c[0].data.status);
    expect(to).toEqual(expect.arrayContaining(["APPROVED", "SENT"]));
    expect(claims.mock.calls.some((c) => String(c[0].data.approvalNote ?? "").includes("approval skipped"))).toBe(true);
  });
  it("refuses to skip the approval for an offer that is not a draft, or has no letter", async () => {
    h.offer = base("SENT");
    expect((await sendWithoutApproval(A, "o1")).ok).toBe(false);
    h.offer = { ...base("DRAFT"), docId: null };
    expect((await sendWithoutApproval(A, "o1")).ok).toBe(false);
  });

  it("withdrawing the offer cancels the open request", async () => {
    h.offer = base("PENDING_APPROVAL");
    expect((await withdrawOffer(A, "o1")).ok).toBe(true);
    expect(h.updates.at(-1)).toMatchObject({ data: { status: "CANCELLED" } });
  });
});
