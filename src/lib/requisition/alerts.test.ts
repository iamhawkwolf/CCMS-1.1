import { describe, expect, it } from "vitest";
import { requisitionAlerts } from "./alerts";

const now = new Date("2026-12-10T06:00:00Z"); // 11:30 IST
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const dueIn = (n: number) => new Date(Date.UTC(2026, 11, 10 + n));
const open = (over: Partial<Parameters<typeof requisitionAlerts>[0]> = {}) => ({ status: "OPEN" as const, deadline: null, createdAt: daysAgo(5), ...over });

describe("requisitionAlerts: deadline", () => {
  it("says nothing more than a week out", () => {
    expect(requisitionAlerts(open({ deadline: dueIn(8) }), now)).toEqual([]);
  });
  it("reminds at 7, 3, 1 and 0 days, one bucket each", () => {
    const bucket = (n: number) => requisitionAlerts(open({ deadline: dueIn(n) }), now)[0]?.bucket;
    expect(bucket(7)).toBe("deadline:due-7");
    expect(bucket(5)).toBe("deadline:due-7"); // between milestones: still the 7-day reminder, already sent
    expect(bucket(3)).toBe("deadline:due-3");
    expect(bucket(1)).toBe("deadline:due-1");
    expect(bucket(0)).toBe("deadline:due-0");
  });
  it("repeats every 3 days once overdue, and escalates to the admins", () => {
    const a = requisitionAlerts(open({ deadline: dueIn(-1) }), now)[0]!;
    expect(a).toMatchObject({ kind: "deadline", bucket: "deadline:overdue-0", escalate: true, days: -1 });
    expect(requisitionAlerts(open({ deadline: dueIn(-3) }), now)[0]!.bucket).toBe("deadline:overdue-0");
    expect(requisitionAlerts(open({ deadline: dueIn(-4) }), now)[0]!.bucket).toBe("deadline:overdue-1");
  });
  it("gives up on one that is months overdue", () => {
    expect(requisitionAlerts(open({ deadline: dueIn(-90) }), now)).toEqual([]);
  });
  it("a deadline that is merely approaching does not escalate", () => {
    expect(requisitionAlerts(open({ deadline: dueIn(1) }), now)[0]!.escalate).toBe(false);
  });
});

describe("requisitionAlerts: ageing", () => {
  it("is quiet for a young requisition", () => {
    expect(requisitionAlerts(open({ createdAt: daysAgo(29) }), now)).toEqual([]);
  });
  it("alerts at 30, 60 and 90 days, and only the latest milestone reached", () => {
    expect(requisitionAlerts(open({ createdAt: daysAgo(30) }), now)[0]).toMatchObject({ kind: "ageing", bucket: "ageing:30", escalate: false });
    expect(requisitionAlerts(open({ createdAt: daysAgo(59) }), now)[0]!.bucket).toBe("ageing:30");
    expect(requisitionAlerts(open({ createdAt: daysAgo(75) }), now)[0]).toMatchObject({ bucket: "ageing:60", escalate: true });
    expect(requisitionAlerts(open({ createdAt: daysAgo(400) }), now)[0]!.bucket).toBe("ageing:90");
  });
  it("can raise both a deadline and an ageing alert", () => {
    const a = requisitionAlerts(open({ createdAt: daysAgo(40), deadline: dueIn(-2) }), now);
    expect(a.map((x) => x.kind)).toEqual(["deadline", "ageing"]);
  });
});

describe("requisitionAlerts: status", () => {
  it.each(["ON_HOLD", "CLOSED", "CANCELLED"] as const)("does not chase a requisition that is %s", (status) => {
    expect(requisitionAlerts(open({ status, createdAt: daysAgo(100), deadline: dueIn(-5) }), now)).toEqual([]);
  });
});
