import { beforeEach, describe, expect, it, vi } from "vitest";

const readSession = vi.fn();
const userFind = vi.fn();
vi.mock("./session", () => ({ readSession: () => readSession() }));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: (a: unknown) => userFind(a) } } }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));

import { getCtx, requireClientUser, requireStaff } from "./context";

const user = (status: "ACTIVE" | "SUSPENDED", role = "ADMIN") => ({ id: "u1", name: "A", email: "a@x.in", role, active: true, sessionVersion: 0, consultancyId: "c1", clientId: role === "CLIENT_USER" ? "cl1" : null, consultancy: { name: "C", plan: "PRO", isDemo: false, status } });

describe("a paused consultancy (T45)", () => {
  beforeEach(() => { readSession.mockReset().mockResolvedValue({ userId: "u1", version: 0 }); userFind.mockReset(); });

  it("works as before while active", async () => {
    userFind.mockResolvedValue(user("ACTIVE"));
    expect(await getCtx()).toMatchObject({ userId: "u1", consultancyId: "c1" });
  });
  it("has no signed-in person once paused, so /app and every action stop", async () => {
    userFind.mockResolvedValue(user("SUSPENDED"));
    expect(await getCtx()).toBeNull();
  });
  it("sends paused staff to the paused notice, not a login loop", async () => {
    userFind.mockResolvedValue(user("SUSPENDED"));
    await expect(requireStaff()).rejects.toThrow("REDIRECT /paused");
  });
  it("does the same for the client portal", async () => {
    userFind.mockResolvedValue(user("SUSPENDED", "CLIENT_USER"));
    await expect(requireClientUser()).rejects.toThrow("REDIRECT /paused");
  });
  it("still sends a signed-out visitor to the login page", async () => {
    readSession.mockResolvedValue(null);
    await expect(requireStaff()).rejects.toThrow("REDIRECT /login");
  });
});
