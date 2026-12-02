import { describe, expect, it } from "vitest";
import { ACTION_ROLES, PERMISSION_TABLE, can, type Action } from "./permissions";

describe("permissions", () => {
  // Consultants may do their own work (making letters, running requisitions, keeping staff records and the vault); everything that changes the account stays with admins.
  const CONSULTANT_ACTIONS: Action[] = ["documents.create", "requisitions.manage", "candidates.manage", "employees.manage", "vault.manage"];

  it("only admins manage the team, clients, assignments, settings and templates", () => {
    for (const action of Object.keys(ACTION_ROLES) as Action[]) {
      expect(can("ADMIN", action)).toBe(true);
      expect(can("CONSULTANT", action)).toBe(CONSULTANT_ACTIONS.includes(action));
      expect(can("CLIENT_USER", action)).toBe(false);
    }
  });

  it("the display table has a row for each of the three roles", () => {
    expect(PERMISSION_TABLE.length).toBeGreaterThan(0);
    for (const r of PERMISSION_TABLE) expect([r.what, r.admin, r.consultant, r.client].every((v) => v.length > 0)).toBe(true);
  });
});
