import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCtx = vi.fn();
vi.mock("@/lib/auth/context", () => ({ getCtx: () => getCtx() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));

import { requireOwner } from "./guard";

const person = (email: string, role: string) => ({ userId: "u", name: "N", email, role, consultancyId: "c", consultancyName: "C", plan: "PRO", isDemo: false, clientId: null });

describe("owner allowlist guard", () => {
  const was = process.env.PLATFORM_ADMIN_EMAILS;
  beforeEach(() => { process.env.PLATFORM_ADMIN_EMAILS = "Owner@Banyanroot.in, second@x.in"; getCtx.mockReset(); });
  afterEach(() => { if (was === undefined) delete process.env.PLATFORM_ADMIN_EMAILS; else process.env.PLATFORM_ADMIN_EMAILS = was; });

  it("lets a listed admin in, whatever the letter case", async () => {
    getCtx.mockResolvedValue(person("owner@banyanroot.in", "ADMIN"));
    await expect(requireOwner()).resolves.toMatchObject({ email: "owner@banyanroot.in" });
  });
  it("shows 'not found' to a customer's admin", async () => {
    getCtx.mockResolvedValue(person("admin@customer.in", "ADMIN"));
    await expect(requireOwner()).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("shows 'not found' to a listed email that is not an admin", async () => {
    getCtx.mockResolvedValue(person("owner@banyanroot.in", "CONSULTANT"));
    await expect(requireOwner()).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("shows 'not found' to a client user and to someone signed out", async () => {
    getCtx.mockResolvedValue(person("owner@banyanroot.in", "CLIENT_USER"));
    await expect(requireOwner()).rejects.toThrow("NEXT_NOT_FOUND");
    getCtx.mockResolvedValue(null);
    await expect(requireOwner()).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("admits nobody when the list is empty", async () => {
    process.env.PLATFORM_ADMIN_EMAILS = "";
    getCtx.mockResolvedValue(person("owner@banyanroot.in", "ADMIN"));
    await expect(requireOwner()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
