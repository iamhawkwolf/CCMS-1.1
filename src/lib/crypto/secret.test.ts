import { describe, expect, it } from "vitest";
import { EncryptionKeyError, decryptSecret, encryptSecret, loadKey } from "./secret";

const KEY = Buffer.alloc(32, 7);

describe("encryptSecret", () => {
  it("round-trips and never stores the plain text", () => {
    const stored = encryptSecret("ABCDE1234F", KEY);
    expect(stored).not.toContain("ABCDE1234F");
    expect(stored.startsWith("v1.")).toBe(true);
    expect(decryptSecret(stored, KEY)).toBe("ABCDE1234F");
  });
  it("uses a fresh nonce each time", () => {
    expect(encryptSecret("same", KEY)).not.toBe(encryptSecret("same", KEY));
  });
  it("refuses a tampered value or the wrong key", () => {
    const stored = encryptSecret("123456789012", KEY);
    const parts = stored.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(decryptSecret(parts.join("."), KEY)).toBeNull();
    expect(decryptSecret(stored, Buffer.alloc(32, 9))).toBeNull();
    expect(decryptSecret("not encrypted", KEY)).toBeNull();
    expect(decryptSecret(null, KEY)).toBeNull();
  });
});

describe("loadKey", () => {
  it("fails clearly when the key is missing or the wrong size", () => {
    expect(() => loadKey("")).toThrow(EncryptionKeyError);
    expect(() => loadKey(undefined)).toThrow(/ENCRYPTION_KEY is not set/);
    expect(() => loadKey("short")).toThrow(/32 bytes/);
  });
  it("accepts 64 hex characters or base64 of 32 bytes", () => {
    expect(loadKey("ab".repeat(32))).toHaveLength(32);
    expect(loadKey(Buffer.alloc(32, 1).toString("base64"))).toHaveLength(32);
  });
});
