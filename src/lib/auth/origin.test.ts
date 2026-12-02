import { describe, expect, it } from "vitest";
import { sameOrigin } from "./origin";

const req = (headers: Record<string, string>) => new Request("https://app.example.com/api/x", { method: "POST", headers });

describe("sameOrigin", () => {
  it("accepts the page's own host", () => {
    expect(sameOrigin(req({ origin: "https://app.example.com", host: "app.example.com" }), undefined)).toBe(true);
  });
  it("accepts the configured APP_URL and a forwarded host", () => {
    expect(sameOrigin(req({ origin: "https://crm.example.in", host: "internal:3000" }), "https://crm.example.in")).toBe(true);
    expect(sameOrigin(req({ origin: "https://crm.example.in", host: "internal:3000", "x-forwarded-host": "crm.example.in, proxy" }), undefined)).toBe(true);
  });
  it("refuses a missing, foreign or malformed origin", () => {
    expect(sameOrigin(req({ host: "app.example.com" }), undefined)).toBe(false);
    expect(sameOrigin(req({ origin: "https://evil.example", host: "app.example.com" }), "https://app.example.com")).toBe(false);
    expect(sameOrigin(req({ origin: "null", host: "app.example.com" }), undefined)).toBe(false);
    expect(sameOrigin(req({ origin: "https://app.example.com.evil.example", host: "app.example.com" }), undefined)).toBe(false);
  });
  it("a broken APP_URL never widens access", () => {
    expect(sameOrigin(req({ origin: "https://evil.example", host: "app.example.com" }), "not a url")).toBe(false);
  });
});
