import { describe, expect, it } from "vitest";
import { utcDate } from "@/lib/hr/dates";
import { canBeClientVisible, detectFile, expiryReminder, expiryState, safeFileName, storageKey } from "./rules";

const bytes = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]);

describe("detectFile", () => {
  it("trusts the first bytes, not the name", () => {
    expect(detectFile("scan.pdf", bytes(0x25, 0x50, 0x44, 0x46))?.contentType).toBe("application/pdf");
    expect(detectFile("renamed.png", bytes(0x25, 0x50, 0x44, 0x46))?.ext).toBe("pdf");
    expect(detectFile("photo.jpeg", bytes(0xff, 0xd8, 0xff, 0xe0))?.contentType).toBe("image/jpeg");
    expect(detectFile("id.png", bytes(0x89, 0x50, 0x4e, 0x47))?.inline).toBe(true);
  });
  it("accepts Office files only with the right extension, and as download-only", () => {
    const zip = bytes(0x50, 0x4b, 0x03, 0x04);
    expect(detectFile("a.docx", zip)).toMatchObject({ ext: "docx", inline: false });
    expect(detectFile("a.xlsx", zip)?.ext).toBe("xlsx");
    expect(detectFile("a.zip", zip)).toBeNull();
    expect(detectFile("old.doc", bytes(0xd0, 0xcf, 0x11, 0xe0))?.ext).toBe("doc");
    expect(detectFile("old.exe", bytes(0xd0, 0xcf, 0x11, 0xe0))).toBeNull();
  });
  it("accepts plain CSV but not binary data named csv or anything else", () => {
    expect(detectFile("attendance.csv", new TextEncoder().encode("name,days\nA,22"))?.ext).toBe("csv");
    expect(detectFile("x.csv", bytes(1, 2, 0, 3))).toBeNull();
    expect(detectFile("run.exe", bytes(0x4d, 0x5a))).toBeNull();
    expect(detectFile("notes.txt", new TextEncoder().encode("hello"))).toBeNull();
  });
});

describe("rules", () => {
  it("keeps personal papers away from client users", () => {
    for (const c of ["ID", "EDUCATION", "EMPLOYMENT", "BANK", "BGV"] as const) expect(canBeClientVisible(c)).toBe(false);
    for (const c of ["CONTRACT", "POLICY", "LETTER", "STATUTORY", "ATTENDANCE", "OTHER"] as const) expect(canBeClientVisible(c)).toBe(true);
  });
  it("makes safe names and private keys", () => {
    expect(safeFileName("..\\..\\evil/Résumé <final>.pdf", "pdf")).toBe("Rsum final.pdf");
    expect(safeFileName("???", "pdf")).toBe("file.pdf");
    const k = storageKey("c1", "d1", 2, "pdf");
    expect(k).toMatch(/^vault\/c1\/d1\/v2-[0-9a-f]{12}\.pdf$/);
    expect(storageKey("c1", "d1", 2, "pdf")).not.toBe(k);
  });
  it("classifies expiry", () => {
    const today = utcDate(2026, 12, 10);
    expect(expiryState(null, today)).toBe("none");
    expect(expiryState(utcDate(2027, 3, 1), today)).toBe("ok");
    expect(expiryState(utcDate(2026, 12, 25), today)).toBe("soon");
    expect(expiryState(utcDate(2026, 12, 10), today)).toBe("soon");
    expect(expiryState(utcDate(2026, 12, 9), today)).toBe("expired");
  });
  it("sends one reminder per milestone, then one expired notice", () => {
    expect(expiryReminder(45)).toBeNull();
    expect(expiryReminder(30)?.key).toBe("30");
    expect(expiryReminder(12)?.key).toBe("30");
    expect(expiryReminder(7)?.key).toBe("7");
    expect(expiryReminder(1)?.title).toBe("expires tomorrow");
    expect(expiryReminder(0)?.title).toBe("expires today");
    expect(expiryReminder(-3)).toEqual({ key: "expired", title: "has expired" });
    expect(expiryReminder(-40)).toBeNull();
  });
});
