import { beforeEach, describe, expect, it, vi } from "vitest";

const ctx = { userId: "u1", consultancyId: "c1", plan: "STARTER" as string, role: "ADMIN" };
const clientCount = vi.fn();
const reqCount = vi.fn();
const clientUpdate = vi.fn();
const clientCreate = vi.fn();
const getClientFor = vi.fn();
const audit = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    client: { count: (a: unknown) => clientCount(a), update: (a: unknown) => clientUpdate(a), create: (a: unknown) => clientCreate(a) },
    requisition: { count: (a: unknown) => reqCount(a) },
  },
}));
vi.mock("@/lib/auth/context", () => ({
  requireCan: async () => ctx,
  requireStaff: async () => ctx,
  getClientFor: (...a: unknown[]) => getClientFor(...a),
}));
vi.mock("@/lib/flash", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));
vi.mock("@/lib/features/server", () => ({ isFeatureOn: async () => false }));
vi.mock("@/lib/services/compliance", () => ({ ensureComplianceTasks: async () => undefined }));

import { archiveClient, createClient, restoreClient } from "./actions";
import { PLAN_LIMITS } from "@/lib/features/registry";

const limit = PLAN_LIMITS.STARTER.maxClients as number;
const goes = async (p: Promise<unknown>) => { try { await p; return "no redirect"; } catch (e) { return decodeURIComponent((e as Error).message); } };

beforeEach(() => {
  [clientCount, reqCount, clientUpdate, clientCreate, getClientFor, audit].forEach((m) => m.mockReset());
  getClientFor.mockResolvedValue({ id: "k1", name: "Acme Textiles", active: true });
});

describe("the plan limit counts clients in use only", () => {
  it("asks the database for active clients, not every client ever added", async () => {
    clientCount.mockResolvedValue(limit);
    const form = new FormData();
    form.set("name", "New Client Pvt Ltd"); form.set("state", "KA");
    const res = await createClient(undefined as never, form);
    expect(clientCount).toHaveBeenCalledWith({ where: { consultancyId: "c1", active: true } });
    expect(res?.error).toBe(`Your plan allows ${limit} clients at a time. Archive one you no longer work with, or upgrade to add more.`);
    expect(clientCreate).not.toHaveBeenCalled();
  });
});

describe("archiving a client", () => {
  it("is refused while the client has open or on-hold requisitions, and nothing changes", async () => {
    reqCount.mockResolvedValue(2);
    const where = await goes(archiveClient("k1"));
    expect(reqCount).toHaveBeenCalledWith({ where: { clientId: "k1", status: { in: ["OPEN", "ON_HOLD"] } } });
    expect(where).toContain("REDIRECT /app/clients/k1?error=");
    expect(where).toContain("2 open or on-hold requisitions");
    expect(clientUpdate).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
  it("puts the client away when nothing is open, and records it", async () => {
    reqCount.mockResolvedValue(0);
    const where = await goes(archiveClient("k1"));
    expect(clientUpdate).toHaveBeenCalledWith({ where: { id: "k1" }, data: { active: false } });
    expect(audit).toHaveBeenCalledWith("c1", "u1", "client.archive", "Client", "k1");
    expect(where).toContain("REDIRECT /app/clients?notice=");
  });
});

describe("restoring a client", () => {
  it("is refused when the plan is already full", async () => {
    clientCount.mockResolvedValue(limit);
    const where = await goes(restoreClient("k1"));
    expect(where).toContain("error=");
    expect(where).toContain(`allows ${limit} clients at a time`);
    expect(clientUpdate).not.toHaveBeenCalled();
  });
  it("brings the client back when there is room", async () => {
    clientCount.mockResolvedValue(limit - 1);
    const where = await goes(restoreClient("k1"));
    expect(clientUpdate).toHaveBeenCalledWith({ where: { id: "k1" }, data: { active: true } });
    expect(audit).toHaveBeenCalledWith("c1", "u1", "client.restore", "Client", "k1");
    expect(where).toContain("notice=Client restored.");
  });
});
