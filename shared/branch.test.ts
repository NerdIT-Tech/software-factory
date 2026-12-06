import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { branchFor, issueOfBranch } from "./branch.ts";

describe("the agent branch name", () => {
  it("parses the issue number back from a formatted branch", () => {
    for (const issue of [1, 7, 42, 100, 999_999_999]) {
      assert.equal(issueOfBranch(branchFor(issue)), issue);
    }
  });

  it("returns undefined for a branch that isn't an agent branch", () => {
    for (const branch of ["main", "feature/issue-5", "agent/issue-", "agent/issue-abc", "agent/issue-0", "agent/issue-1e2"]) {
      assert.equal(issueOfBranch(branch), undefined, branch);
    }
  });

  it("refuses to format a number that isn't a positive integer", () => {
    for (const issue of [0, -1, 1.5, Number.NaN]) {
      assert.throws(() => branchFor(issue), /positive integer/, String(issue));
    }
  });
});
