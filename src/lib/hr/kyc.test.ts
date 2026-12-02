import { describe, expect, it } from "vitest";
import { checkKyc, kycMissing, maskAadhaar, maskTail } from "./kyc";

describe("checkKyc", () => {
  it("cleans and accepts good values", () => {
    expect(checkKyc("pan", " abcde 1234-f ")).toEqual({ ok: true, value: "ABCDE1234F" });
    expect(checkKyc("aadhaar", "1234 5678 9012")).toEqual({ ok: true, value: "123456789012" });
    expect(checkKyc("aadhaar", "9012")).toEqual({ ok: true, value: "9012" });
    expect(checkKyc("ifsc", "hdfc0001234")).toEqual({ ok: true, value: "HDFC0001234" });
    expect(checkKyc("esi", "1234567890")).toEqual({ ok: true, value: "1234567890" });
  });
  it("treats empty as no value", () => {
    expect(checkKyc("pan", "  ")).toEqual({ ok: true, value: null });
    expect(checkKyc("bank", undefined)).toEqual({ ok: true, value: null });
  });
  it("refuses bad shapes with a plain message", () => {
    for (const [k, v] of [["pan", "ABCDE12345"], ["aadhaar", "12345"], ["bank", "12ab"], ["uan", "1234"], ["esi", "123"], ["ifsc", "HDFC1001234"]] as const) {
      const r = checkKyc(k, v);
      expect(r.ok).toBe(false);
    }
  });
});

describe("masks", () => {
  it("shows only the last four", () => {
    expect(maskTail("50100123456789")).toBe("••••••••••6789");
    expect(maskTail("ABCDE1234F")).toBe("••••••234F");
    expect(maskTail("123")).toBe("••••");
    expect(maskAadhaar("123456789012")).toBe("•••• •••• 9012");
    expect(maskAadhaar("9012")).toBe("•••• 9012");
  });
});

describe("kycMissing", () => {
  it("lists what is still to collect", () => {
    const none = { pan: false, aadhaar: false, bank: false, uan: false, esi: false };
    expect(kycMissing(none)).toEqual(["PAN", "Aadhaar reference", "Bank account"]);
    expect(kycMissing(none, { needsUan: true, needsEsi: true })).toHaveLength(5);
    expect(kycMissing({ ...none, pan: true, aadhaar: true, bank: true })).toEqual([]);
  });
});
