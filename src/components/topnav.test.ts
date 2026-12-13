import { describe, expect, it } from "vitest";
import { groupNav } from "./topnav";

const item = (href: string) => ({ href, label: href });

describe("groupNav", () => {
  it("keeps everyday places as tabs and files the rest under headings", () => {
    const all = ["/app", "/app/clients", "/app/tasks", "/app/candidates", "/app/requisitions", "/app/waiting", "/app/invoices", "/app/compliance", "/app/analytics", "/app/team"].map(item);
    const { primary, groups } = groupNav(all);
    expect(primary.map((i) => i.href)).toEqual(["/app", "/app/clients", "/app/tasks", "/app/candidates", "/app/requisitions"]);
    expect(groups.map((g) => g.label)).toEqual(["Hiring", "Billing", "HR and compliance", "More"]);
    expect(groups.flatMap((g) => g.items).length).toBe(5);
  });
  it("leaves out a heading with nothing under it", () => {
    expect(groupNav(["/app", "/app/team"].map(item)).groups.map((g) => g.label)).toEqual(["More"]);
  });
});
