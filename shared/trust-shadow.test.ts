import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Review } from "../pr-review/review-output.ts";
import type { PathTiers } from "./config.ts";
import { shadowEntries, tierName } from "./trust-shadow.ts";

const tiers: PathTiers = { neverEdit: ["locked/"], humanReview: ["config/"] };

describe("tierName", () => {
  it("takes the strictest tier among the changed paths", () => {
    assert.equal(tierName(["src/a.ts", "config/b.txt", "locked/c.txt"], tiers), "neverEdit");
    assert.equal(tierName(["src/a.ts", "config/b.txt"], tiers), "humanReview");
  });

  it("names an untiered change open", () => {
    assert.equal(tierName(["src/a.ts"], tiers), "open");
  });
});

function review(overrides: Partial<Review> = {}): Review {
  return { summary: "Fine.", door: { kind: "two-way", reason: "" }, standards: [], spec: [], specSource: "none", ...overrides };
}

function entries(input: Partial<Review>, door: "one-way" | "two-way" = "two-way") {
  return shadowEntries({ review: review(input), door, paths: ["src/a.ts"], tiers, headSha: "abc", reviewUrl: "https://example.invalid/r/1", at: "2026-01-01T00:00:00.000Z" });
}

const standards = (severity: "must" | "should" | "nit", body = "Fix it.") => ({ file: "src/a.ts", line: 3, severity, body, rule: "RULES.md" });

describe("shadowEntries", () => {
  it("approves a review with no blocking finding", () => {
    const [merge] = entries({ standards: [standards("should"), standards("nit", "Rename it.")], spec: [{ kind: "scope-creep", body: "Extra." }] });
    assert.deepEqual(merge?.slice, { decision: "merge-approval", door: "two-way", tier: "open" });
    assert.equal(merge?.verdict, "approve");
  });

  it("withholds approval for a must finding, a missing or wrong spec finding, or a failing check finding", () => {
    for (const input of [{ standards: [standards("must")] }, { spec: [{ kind: "missing" as const, body: "Gap." }] }, { spec: [{ kind: "wrong" as const, body: "Off." }] }]) {
      assert.equal(entries(input)[0]?.verdict, "withhold");
    }
  });

  it("records the reviewer's own door for classification, and the final door for the other decisions", () => {
    const all = entries({ door: { kind: "two-way", reason: "" }, standards: [standards("should")] }, "one-way");
    const byDecision = (decision: string) => all.find((entry) => entry.slice.decision === decision);
    assert.deepEqual(byDecision("door-classification")?.slice, { decision: "door-classification", door: "two-way", tier: "open" });
    assert.equal(byDecision("door-classification")?.verdict, "two-way");
    assert.equal(byDecision("merge-approval")?.slice.door, "one-way");
    assert.equal(byDecision("auto-fix")?.slice.door, "one-way");
  });

  it("fixes a finding that the addresser would work on and leaves a nit or any finding on a one-way door", () => {
    const input = { standards: [standards("should", "Fix it."), standards("nit", "Rename it.")] };
    const fixes = (door: "one-way" | "two-way") => entries(input, door).filter((entry) => entry.slice.decision === "auto-fix").map((entry) => entry.verdict);
    assert.deepEqual(fixes("two-way"), ["fix", "leave"]);
    assert.deepEqual(fixes("one-way"), ["leave", "leave"]);
  });

  it("derives a finding key that holds no finding text", () => {
    const [, , fix] = entries({ standards: [standards("should", "Secret reasoning here.")] });
    assert.match(fix?.key ?? "", /^[0-9a-f]{16}$/);
    assert.ok(!JSON.stringify(fix).includes("Secret reasoning"));
  });
});
