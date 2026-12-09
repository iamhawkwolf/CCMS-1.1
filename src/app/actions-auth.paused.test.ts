import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const userFind = vi.fn(), userUpdate = vi.fn(), createSession = vi.fn();
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: (a: unknown) => userFind(a), update: (a: unknown) => userUpdate(a) } } }));
vi.mock("@/lib/auth/session", () => ({ createSession: (...a: unknown[]) => createSession(...a), destroySession: vi.fn() }));
vi.mock("@/lib/auth/limits", () => ({ blockedMs: async () => 0, clear: async () => undefined, clientIp: async () => null, hit: async () => 0, keyFor: () => "k" }));
vi.mock("@/lib/demo/mode", () => ({ signupOpen: () => false }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));

import { login } from "./actions-auth";

const form = (email: string, password: string) => { const f = new FormData(); f.set("email", email); f.set("password", password); return f; };
const row = (status: string) => ({ id: "u1", email: "a@x.in", role: "ADMIN", active: true, passwordHash: bcrypt.hashSync("right-password", 4), consultancy: { status } });

describe("sign-in for a paused consultancy (T45)", () => {
  beforeEach(() => { userFind.mockReset(); userUpdate.mockReset(); createSession.mockReset(); });

  it("signs in as before while active", async () => {
    userFind.mockResolvedValue(row("ACTIVE"));
    await expect(login(undefined, form("a@x.in", "right-password"))).rejects.toThrow("REDIRECT /app");
    expect(createSession).toHaveBeenCalledOnce();
  });
  it("starts no session once paused and says why", async () => {
    userFind.mockResolvedValue(row("SUSPENDED"));
    await expect(login(undefined, form("a@x.in", "right-password"))).rejects.toThrow("REDIRECT /paused");
    expect(createSession).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
  });
  it("does not reveal the pause to someone with the wrong password", async () => {
    userFind.mockResolvedValue(row("SUSPENDED"));
    const r = await login(undefined, form("a@x.in", "wrong-password"));
    expect(r?.error).toBe("Email or password is incorrect");
  });
});
