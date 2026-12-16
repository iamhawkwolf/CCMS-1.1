import { beforeEach, describe, expect, it, vi } from "vitest";

const readSession = vi.fn();
const userFind = vi.fn();
const createSession = vi.fn();
vi.mock("./session", () => ({ readSession: () => readSession(), createSession: (...a: unknown[]) => createSession(...a), destroySession: async () => undefined }));
vi.mock("@/lib/auth/session", () => ({ readSession: () => readSession(), createSession: (...a: unknown[]) => createSession(...a), destroySession: async () => undefined }));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: (a: unknown) => userFind(a), update: async () => undefined } } }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/flash", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
vi.mock("bcryptjs", () => ({ default: { compare: async () => true, hash: async () => "h" }, compare: async () => true, hash: async () => "h" }));
vi.mock("@/lib/auth/limits", () => ({ blockedMs: async () => 0, clear: async () => undefined, clientIp: async () => null, hit: async () => 0, keyFor: (a: string, b: string) => `${a}:${b}` }));

import { getCtx } from "./context";
import { login } from "@/app/actions-auth";

const portalUser = (clientActive: boolean) => ({
  id: "u1", name: "Ravi", email: "ravi@acme.in", role: "CLIENT_USER", active: true, sessionVersion: 0, passwordHash: "x",
  consultancyId: "c1", clientId: "k1", consultancy: { status: "ACTIVE", name: "Demo", plan: "PRO", isDemo: false }, client: { active: clientActive },
});

describe("portal logins of an archived client", () => {
  beforeEach(() => { readSession.mockReset().mockResolvedValue({ userId: "u1", version: 0 }); userFind.mockReset(); createSession.mockReset(); });

  it("keep working while the client is active", async () => {
    userFind.mockResolvedValue(portalUser(true));
    expect(await getCtx()).toMatchObject({ userId: "u1" });
  });
  it("stop working once the client is archived: an open session is signed out", async () => {
    userFind.mockResolvedValue(portalUser(false));
    expect(await getCtx()).toBeNull();
  });
  it("cannot sign in again, and are told why", async () => {
    userFind.mockResolvedValue(portalUser(false));
    const form = new FormData(); form.set("email", "ravi@acme.in"); form.set("password", "whatever-123");
    const res = await login(undefined, form);
    expect(res?.error).toBe("This company's access is switched off. Ask your consultancy to restore it.");
    expect(createSession).not.toHaveBeenCalled();
  });
  it("sign in as usual when the client is active", async () => {
    userFind.mockResolvedValue(portalUser(true));
    const form = new FormData(); form.set("email", "ravi@acme.in"); form.set("password", "whatever-123");
    await expect(login(undefined, form)).rejects.toThrow("REDIRECT /portal");
    expect(createSession).toHaveBeenCalled();
  });
});
