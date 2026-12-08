import { describe, expect, it } from "vitest";
import { checkFilterName, cleanDay, cleanFilterQuery, describeAction, exportFileName, isExportKind, isSavedScope, parseQuery, rupees, savedHref, withBom } from "./rules";

describe("parseQuery", () => {
  it("needs two characters", () => {
    expect(parseQuery("a").ok).toBe(false);
    expect(parseQuery("  ").ok).toBe(false);
    expect(parseQuery(null).ok).toBe(false);
    expect(parseQuery("ac").ok).toBe(true);
  });
  it("recognises a phone number however it is written", () => {
    for (const p of ["98765 43210", "+91 98765-43210", "(080) 4000 1200", "9876543210"]) expect(parseQuery(p).phoneLike, p).toBe(true);
    expect(parseQuery("+91 98765 43210").tail).toBe("9876543210");
    expect(parseQuery("98765").tail).toBe("98765");
  });
  it("does not take a name or an invoice number for a phone", () => {
    expect(parseQuery("Priya Nair").phoneLike).toBe(false);
    expect(parseQuery("INV/2026-27/0007").phoneLike).toBe(false);
    expect(parseQuery("12").phoneLike).toBe(false);
  });
  it("tidies spaces and caps the length", () => {
    expect(parseQuery("  Priya   Nair ").text).toBe("Priya Nair");
    expect(parseQuery("x".repeat(500)).text).toHaveLength(80);
  });
});

describe("export helpers", () => {
  it("knows its kinds and names the file", () => {
    expect(isExportKind("invoices")).toBe(true);
    expect(isExportKind("passwords")).toBe(false);
    expect(exportFileName("invoices", "2026-12-07")).toBe("invoices-2026-12-07.csv");
  });
  it("reads days strictly", () => {
    expect(cleanDay("2026-12-07")).toBe("2026-12-07");
    expect(cleanDay("2026-02-30")).toBeNull();
    expect(cleanDay("07/12/2026")).toBeNull();
    expect(cleanDay(undefined)).toBeNull();
  });
  it("turns paise into rupees a sheet can add", () => {
    expect(rupees(118_050)).toBe(1180.5);
    expect(rupees(-500)).toBe(-5);
    expect(withBom("a,b").charCodeAt(0)).toBe(0xfeff);
  });
});

describe("saved filters", () => {
  it("keeps only plain filters", () => {
    expect(cleanFilterQuery("?view=board&client=abc&who=me&error=boom&page=")).toBe("view=board&client=abc&who=me");
    expect(cleanFilterQuery("a b=1&OK=2&x=" + "y".repeat(100))).toBe("");
    expect(cleanFilterQuery("")).toBe("");
  });
  it("checks names and builds links", () => {
    expect(checkFilterName("x")).toMatch(/name/);
    expect(checkFilterName("y".repeat(41))).toMatch(/under/);
    expect(checkFilterName("Overdue for Acme")).toBeNull();
    expect(savedHref("TASKS", "who=me")).toBe("/app/tasks?who=me");
    expect(savedHref("INVOICES", "")).toBe("/app/invoices");
    expect(isSavedScope("TASKS")).toBe(true);
    expect(isSavedScope("EMPLOYEES")).toBe(false);
  });
});

describe("describeAction", () => {
  it("uses plain words and the one detail that matters", () => {
    expect(describeAction("invoice.payment", { amountPaise: 100, receipt: "RCT/1" })).toBe("Payment recorded: receipt RCT/1");
    expect(describeAction("invoice.credit", { number: "CN/1", reason: "x" })).toBe("Credit note issued: CN/1");
    expect(describeAction("task.complete")).toBe("Marked done");
    expect(describeAction("time.edit", { reason: "Call ran an hour" })).toBe("Time entry changed: Call ran an hour");
    expect(describeAction("task.move", { status: "IN_PROGRESS" })).toBe("Moved to another column: in progress");
  });
  it("copes with an action it has no words for", () => {
    expect(describeAction("something.new_thing")).toBe("Something new thing");
    expect(describeAction("task.create", null)).toBe("Task created");
  });
});
