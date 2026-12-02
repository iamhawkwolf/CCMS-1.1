import { describe, expect, it } from "vitest";
import { paymentLines, parseBusiness } from "./validate";

const base = { name: "Acme HR", gstin: "29ABCDE1234F1Z5", pan: "ABCDE1234F", state: "KA", address: "12 MG Road" };

describe("parseBusiness", () => {
  it("accepts a complete, consistent profile and normalises case and spaces", () => {
    const r = parseBusiness({ ...base, gstin: " 29abcde1234f1z5 ", pan: "abcde1234f", bankAccountNo: "123456789012", bankIfsc: "hdfc0001234", upiId: "acme@okhdfc", brandColor: "#458EEC" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toMatchObject({ gstin: "29ABCDE1234F1Z5", pan: "ABCDE1234F", bankIfsc: "HDFC0001234", brandColor: "#458eec" });
  });

  it("turns blank optional fields into null", () => {
    const r = parseBusiness({ name: "Acme HR" });
    expect(r).toMatchObject({ ok: true, data: { gstin: null, state: null, bankAccountNo: null, upiId: null } });
  });

  it("needs a name", () => {
    const r = parseBusiness({ name: " " });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.name).toBeTruthy();
  });

  it("rejects malformed GSTIN, PAN, IFSC, UPI, account number and colour", () => {
    const r = parseBusiness({ name: "Acme", gstin: "123", pan: "XYZ", bankAccountNo: "12ab", bankIfsc: "ABC", upiId: "nobank", brandColor: "blue" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["bankAccountNo", "bankIfsc", "brandColor", "gstin", "pan", "upiId"]);
  });

  it("catches a GSTIN that does not belong to the chosen state", () => {
    const r = parseBusiness({ ...base, state: "MH" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.gstin).toMatch(/Maharashtra is 27/);
  });

  it("catches a PAN that is not the one inside the GSTIN", () => {
    const r = parseBusiness({ ...base, pan: "ZZZZZ9999Z" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.pan).toMatch(/does not match/);
  });

  it("wants account number and IFSC together", () => {
    const r = parseBusiness({ name: "Acme", bankAccountNo: "123456789" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.bankIfsc).toBeTruthy();
  });

  it("rejects an unknown state", () => {
    const r = parseBusiness({ name: "Acme", state: "ZZ" });
    expect(r.ok).toBe(false);
  });
});

describe("paymentLines", () => {
  it("lists bank then UPI, and nothing when empty", () => {
    expect(paymentLines({ bankAccountName: null, bankAccountNo: null, bankIfsc: null, bankName: null, upiId: null })).toEqual([]);
    expect(paymentLines({ bankAccountName: "Acme HR", bankAccountNo: "123456789", bankIfsc: "HDFC0001234", bankName: "HDFC", upiId: "acme@okhdfc" })).toEqual(["Acme HR, A/c 123456789, IFSC HDFC0001234, HDFC", "UPI acme@okhdfc"]);
  });
});
