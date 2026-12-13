import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { addCustomer, deleteBlocker, deleteCustomer } from "./service";

interface Opts { userExists?: boolean; pendingFor?: string; loggedIn?: boolean; clients?: number; payments?: number; sub?: boolean; isDemo?: boolean; ownerUser?: boolean; name?: string }
function fake(o: Opts = {}) {
  const deleted: string[] = [];
  const db = {
    user: {
      findUnique: vi.fn(async () => (o.userExists ? { id: "u1" } : null)),
      count: vi.fn(async ({ where }: { where: { lastLoginAt?: unknown; email?: unknown } }) => (where.email ? (o.ownerUser ? 1 : 0) : o.loggedIn ? 1 : 0)),
    },
    invite: { findFirst: vi.fn(async () => (o.pendingFor ? { consultancy: { name: o.pendingFor } } : null)) },
    consultancy: {
      create: vi.fn(async () => ({ id: "new1" })),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => { deleted.push(where.id); }),
      findUnique: vi.fn(async () => ({ id: "c1", name: o.name ?? "Tikare Group", isDemo: o.isDemo ?? false, _count: { clients: o.clients ?? 0, billingPayments: o.payments ?? 0 }, billingSubscription: o.sub ? { id: "s" } : null })),
    },
    retentionRule: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  return { db: db as unknown as PrismaClient, deleted, raw: db };
}
const NEW = { name: "Acme HR", adminName: "Asha", adminEmail: "Asha@Acme.in", plan: "STARTER", billingEmail: "" };

describe("addCustomer refuses a repeated admin email", () => {
  it("when that email already has an account", async () => {
    const f = fake({ userExists: true });
    const r = await addCustomer(f.db, "owner", NEW);
    expect(!r.ok && r.error).toMatch(/already has an account/);
    expect(f.raw.consultancy.create).not.toHaveBeenCalled();
  });
  it("when another customer is still waiting on an invitation to it", async () => {
    const f = fake({ pendingFor: "Tikare Group" });
    const r = await addCustomer(f.db, "owner", NEW);
    expect(!r.ok && r.error).toMatch(/pending invitation \(for Tikare Group\)/);
    expect(f.raw.consultancy.create).not.toHaveBeenCalled();
  });
});

describe("deleting a customer", () => {
  it("is allowed for an account nobody used", async () => { expect(await deleteBlocker(fake().db, "c1", [])).toBeNull(); });
  it("is refused once someone signed in, or there are clients, payments or auto-debit", async () => {
    expect(await deleteBlocker(fake({ loggedIn: true }).db, "c1", [])).toMatch(/signed in/);
    expect(await deleteBlocker(fake({ clients: 2 }).db, "c1", [])).toMatch(/clients/);
    expect(await deleteBlocker(fake({ payments: 1 }).db, "c1", [])).toMatch(/payment/);
    expect(await deleteBlocker(fake({ sub: true }).db, "c1", [])).toMatch(/payment/);
  });
  it("is refused for the demo account and for the owner's own", async () => {
    expect(await deleteBlocker(fake({ isDemo: true }).db, "c1", ["me@x.in"])).toMatch(/demo/);
    expect(await deleteBlocker(fake({ ownerUser: true }).db, "c1", ["me@x.in"])).toMatch(/your own/);
  });
  it("needs the name typed, then removes it", async () => {
    const f = fake();
    expect((await deleteCustomer(f.db, "c1", "wrong", [])).ok).toBe(false);
    expect(f.deleted).toEqual([]);
    const r = await deleteCustomer(f.db, "c1", "  tikare group ", []);
    expect(r.ok).toBe(true);
    expect(f.deleted).toEqual(["c1"]);
  });
  it("does not delete a used account even with the right name", async () => {
    const f = fake({ loggedIn: true });
    expect((await deleteCustomer(f.db, "c1", "Tikare Group", [])).ok).toBe(false);
    expect(f.deleted).toEqual([]);
  });
});
