import { describe, expect, it } from "vitest";
import { checkEnv, hasErrors } from "./env";

const KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
const good = { DATABASE_URL: "postgresql://u:p@db.example.com/x", SESSION_SECRET: "k3j2h4k23jh4k23jh4k23jh4k23jh4", CRON_SECRET: "a-long-random-cron-secret-1234", ENCRYPTION_KEY: KEY, APP_URL: "https://app.mycompany.in", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_1", EMAIL_FROM: "x@y.in", WHATSAPP_PROVIDER: "console", UPLOAD_DIR: "/data" };

describe("checkEnv", () => {
  it("accepts a sound live setup (WhatsApp still on console is only a warning)", () => {
    const p = checkEnv(good, true);
    expect(hasErrors(p)).toBe(false);
    expect(p.map((x) => x.key)).toEqual(["WHATSAPP_PROVIDER"]);
  });
  it("rejects the example secrets and a localhost address on a live server", () => {
    const p = checkEnv({ ...good, SESSION_SECRET: "change-me-to-a-long-random-string", APP_URL: "http://localhost:3000", DATABASE_URL: "postgresql://ccms:ccms@localhost:5432/ccms" }, true);
    expect(p.filter((x) => x.level === "error").map((x) => x.key).sort()).toEqual(["APP_URL", "DATABASE_URL", "SESSION_SECRET"]);
  });
  it("requires https and an encryption key when live, but only warns in development", () => {
    expect(checkEnv({ ...good, APP_URL: "http://app.mycompany.in" }, true).some((x) => x.key === "APP_URL" && x.level === "error")).toBe(true);
    const live = checkEnv({ ...good, ENCRYPTION_KEY: "" }, true);
    expect(live.find((x) => x.key === "ENCRYPTION_KEY")?.level).toBe("error");
    const dev = checkEnv({ DATABASE_URL: "postgresql://ccms:ccms@localhost/ccms", SESSION_SECRET: "x" }, false);
    expect(hasErrors(dev)).toBe(false);
    expect(dev.find((x) => x.key === "SESSION_SECRET")?.level).toBe("warn");
  });
  it("flags demo mode and open sign-up when live", () => {
    const keys = checkEnv({ ...good, DEMO_MODE: "1", ALLOW_SIGNUP: "1" }, true).map((x) => x.key);
    expect(keys).toContain("DEMO_MODE");
    expect(keys).toContain("ALLOW_SIGNUP");
  });
  it("needs every key of a provider that is switched on", () => {
    const p = checkEnv({ ...good, EMAIL_PROVIDER: "resend", RESEND_API_KEY: "", WHATSAPP_PROVIDER: "cloud" }, true);
    const errs = p.filter((x) => x.level === "error").map((x) => x.key);
    expect(errs).toEqual(expect.arrayContaining(["RESEND_API_KEY", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"]));
  });
  it("needs Blob storage on Vercel", () => {
    expect(checkEnv({ ...good, VERCEL: "1" }, true).some((x) => x.key === "BLOB_READ_WRITE_TOKEN" && x.level === "error")).toBe(true);
  });
});

describe("checkEnv: Razorpay auto-debit (T45)", () => {
  it("wants both keys together", () => {
    expect(checkEnv({ ...good, RAZORPAY_KEY_ID: "k" }, true).find((p) => p.key === "RAZORPAY_KEY_SECRET")?.level).toBe("error");
  });
  it("warns when auto-debit has no webhook secret", () => {
    const p = checkEnv({ ...good, RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s" }, true);
    expect(p.find((x) => x.key === "RAZORPAY_BILLING_WEBHOOK_SECRET")?.level).toBe("warn");
    expect(checkEnv({ ...good, RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s", RAZORPAY_BILLING_WEBHOOK_SECRET: "w" }, true).some((x) => x.key === "RAZORPAY_BILLING_WEBHOOK_SECRET")).toBe(false);
  });
  it("says nothing when Razorpay is not used", () => {
    expect(checkEnv(good, true).some((x) => x.key.startsWith("RAZORPAY"))).toBe(false);
  });
});
