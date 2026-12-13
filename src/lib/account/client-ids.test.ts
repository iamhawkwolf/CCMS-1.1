import { describe, expect, it } from "vitest";
import { checkClientTaxIds } from "./validate";

describe("checkClientTaxIds", () => {
  it("accepts a good GSTIN for the right state and tidies the case", () => {
    const r = checkClientTaxIds({ gstin: "29abcde1234f1z5", tan: "blra12345b", state: "KA" });
    expect(r).toEqual({ error: null, gstin: "29ABCDE1234F1Z5", tan: "BLRA12345B" });
  });
  it("rejects a GSTIN of the wrong shape", () => {
    expect(checkClientTaxIds({ gstin: "ABC123", state: "KA" }).error).toMatch(/15 characters/);
  });
  it("rejects a GSTIN whose state code is for another state", () => {
    expect(checkClientTaxIds({ gstin: "27ABCDE1234F1Z5", state: "KA" }).error).toMatch(/starts with 27/);
  });
  it("rejects a bad TAN and allows blanks", () => {
    expect(checkClientTaxIds({ tan: "XYZ", state: "KA" }).error).toMatch(/TAN/);
    expect(checkClientTaxIds({ gstin: null, tan: null, state: "KA" }).error).toBeNull();
  });
});
