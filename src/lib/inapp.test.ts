import { describe, expect, it } from "vitest";
import { renderInApp } from "./inapp";

describe("renderInApp: requisitions", () => {
  it("says who a requisition was assigned by", () => {
    expect(renderInApp("requisition_assigned", { title: "Accountant", client: "Acme", by: "Santhosh", href: "/app/requisitions/r1" })).toEqual({ title: "Assigned to you: Accountant", body: "Acme · by Santhosh", href: "/app/requisitions/r1" });
  });
  it("describes a status change with its reason", () => {
    const v = renderInApp("requisition_status_changed", { title: "Accountant", status: "ON_HOLD", reason: "Budget freeze", by: "Meera" });
    expect(v.title).toBe("Accountant was put on hold");
    expect(v.body).toBe('by Meera · "Budget freeze"');
  });
  it("shows an alert's title and detail", () => {
    const v = renderInApp("requisition_alert", { title: "Accountant", client: "Acme", what: "deadline 2 days overdue", detail: "due 08 Dec 2026", href: "/app/requisitions/r1" });
    expect(v).toEqual({ title: "Accountant: deadline 2 days overdue", body: "Acme · due 08 Dec 2026", href: "/app/requisitions/r1" });
  });
});
