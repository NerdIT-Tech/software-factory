import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseIssue, ruleFor } from "./issue.ts";

const base = { number: 7, title: "Fix it", body: "", labels: [{ name: "bug" }], createdAt: "2026-01-01T00:00:00Z" };

describe("parseIssue", () => {
  it("reads the Issue type's name", () => {
    assert.equal(parseIssue({ ...base, issueType: { id: "IT_1", name: "Bug" } }).issueType, "Bug");
  });

  it("gives an issue with no Issue type no type, whatever its labels say", () => {
    assert.equal(parseIssue({ ...base, issueType: null }).issueType, undefined);
    assert.equal(parseIssue(base).issueType, undefined);
  });
});

describe("ruleFor", () => {
  const rules = [
    ["Bug", "fix"],
    ["Feature", "feat"],
    ["Bug", "chore"],
  ] as const;

  it("returns the value of the first rule that matches", () => {
    assert.equal(ruleFor(rules, "Bug"), "fix");
  });

  it("returns undefined when no rule matches", () => {
    assert.equal(ruleFor(rules, "Task"), undefined);
  });

  it("returns undefined for an issue with no Issue type", () => {
    assert.equal(ruleFor(rules, undefined), undefined);
  });
});
