import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TOUR } from "./tour-content";

const pageFor = (route: string) => join(process.cwd(), "src", "app", ...route.split("/").filter(Boolean), "page.tsx");

describe("guided tour content", () => {
  it("only sends people to pages that exist", () => {
    for (const topic of TOUR) for (const step of topic.steps) {
      if (step.route) expect(existsSync(pageFor(step.route)), `${topic.id}: ${step.route}`).toBe(true);
    }
  });
  it("follows a list only from a page that is given, and into a section that exists", () => {
    for (const topic of TOUR) for (const step of topic.steps) {
      if (step.follow) {
        expect(step.route, `${topic.id}: ${step.title}`).toBeTruthy();
        expect(step.follow.startsWith(step.route!)).toBe(true);
      }
    }
  });
  it("has unique topic ids and a title and body on every step", () => {
    expect(new Set(TOUR.map((t) => t.id)).size).toBe(TOUR.length);
    for (const topic of TOUR) {
      expect(topic.steps.length).toBeGreaterThan(0);
      for (const step of topic.steps) { expect(step.title.trim()).not.toBe(""); expect(step.body.trim()).not.toBe(""); }
    }
  });
});
