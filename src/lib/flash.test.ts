import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ redirect: (u: string): never => { throw new Error(`REDIRECT ${u}`); } }));
const { flashIsValid, signFlash, redirect } = await import("./flash");

const params = (url: string): URLSearchParams => new URL(url, "http://x").searchParams;

describe("signed one-time messages", () => {
  it("accepts a message the server just signed", () => {
    const u = signFlash("/app/clients/new?error=Pick%20a%20state");
    expect(params(u).get("error")).toBe("Pick a state");
    expect(flashIsValid(params(u))).toBe(true);
  });
  it("rejects a hand-written message", () => {
    expect(flashIsValid(params("/app?notice=You%20won"))).toBe(false);
  });
  it("rejects a signed message with its text changed", () => {
    const u = signFlash("/app?notice=Saved").replace("Saved", "Hacked");
    expect(flashIsValid(params(u))).toBe(false);
  });
  it("rejects a message after two minutes", () => {
    const u = signFlash("/app?notice=Saved");
    expect(flashIsValid(params(u), Date.now() + 3 * 60_000)).toBe(false);
  });
  it("leaves addresses without a message, and other sites, alone", () => {
    expect(signFlash("/app/tasks?status=open")).toBe("/app/tasks?status=open");
    expect(signFlash("https://example.com/?error=x")).toBe("https://example.com/?error=x");
  });
  it("keeps other parameters and still stops the caller like the real redirect", () => {
    expect(() => redirect("/portal/requisitions/r1?profile=p1&error=No")).toThrow(/REDIRECT \/portal\/requisitions\/r1\?profile=p1&error=No&fts=\d+&fsig=/);
  });
});
