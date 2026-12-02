import { describe, expect, it } from "vitest";
import { hashIp, signToken, verifyToken } from "./tokens";

const KEY = "a-test-key-that-is-long-enough";
const ID = "cm1abcdefghij0123456789";

describe("signed links", () => {
  it("opens with the right purpose and key", () => {
    const t = signToken("pack", ID, KEY);
    expect(t.startsWith(`${ID}.`)).toBe(true);
    expect(verifyToken("pack", t, KEY)).toBe(ID);
  });
  it("refuses another purpose, another key, another id and a changed signature", () => {
    const t = signToken("pack", ID, KEY);
    expect(verifyToken("offer", t, KEY)).toBeNull();
    expect(verifyToken("pack", t, "a-different-key-entirely-here")).toBeNull();
    expect(verifyToken("pack", t.replace(ID, "cm1zzzzzzzzzzzzzzzzzzzzz"), KEY)).toBeNull();
    expect(verifyToken("pack", t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"), KEY)).toBeNull();
  });
  it("never throws on junk", () => {
    for (const j of ["", "x", ".", "..", "a.b", "../etc/passwd.abc", `${ID}.`, "x".repeat(200), `${ID}.${"y".repeat(60)}`]) expect(verifyToken("pack", j, KEY), j).toBeNull();
    expect(verifyToken("pack", undefined as unknown as string, KEY)).toBeNull();
  });
  it("is stable, so staff can show the same link again", () => {
    expect(signToken("booking", ID, KEY)).toBe(signToken("booking", ID, KEY));
    expect(signToken("booking", ID, KEY)).not.toBe(signToken("offer", ID, KEY));
  });
});

describe("hashIp", () => {
  it("is short, repeatable, and not the address", () => {
    const h = hashIp("203.0.113.9", KEY)!;
    expect(h).toHaveLength(16);
    expect(h).toBe(hashIp("203.0.113.9", KEY));
    expect(h).not.toContain("203");
    expect(hashIp(null, KEY)).toBeNull();
  });
});
