import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Review, SpecFinding, StandardsFinding } from "../pr-review/review-output.ts";
import { actionableFindings, formatFindings } from "./actionable.ts";

/** A review that holds only the findings that a test gives. */
function review(findings: Partial<Pick<Review, "standards" | "spec">>): Review {
  return { summary: "Reviewed.", door: { kind: "two-way", reason: "" }, standards: [], spec: [], specSource: "issue #1", ...findings };
}

function standard(varied: Partial<StandardsFinding> = {}): StandardsFinding {
  return { file: "docs/guide.md", line: 3, severity: "must", body: "Use active voice.", rule: "RULES.md", ...varied };
}

function specFinding(varied: Partial<SpecFinding> = {}): SpecFinding {
  return { kind: "missing", body: "The Spec asks for a test.", ...varied };
}

describe("actionableFindings", () => {
  it("returns nothing for a review with no findings", () => {
    assert.deepEqual(actionableFindings(review({})), []);
  });

  for (const severity of ["must", "should"] as const) {
    it(`keeps a standards finding of severity ${severity}`, () => {
      assert.deepEqual(actionableFindings(review({ standards: [standard({ severity })] })), [
        { location: "docs/guide.md:3", text: `${severity}: Use active voice. (RULES.md)` },
      ]);
    });
  }

  it("leaves out a standards finding of severity nit", () => {
    const standards = [standard({ severity: "nit", line: 1 }), standard({ line: 2 }), standard({ severity: "nit", line: 3 })];
    assert.deepEqual(actionableFindings(review({ standards })), [{ location: "docs/guide.md:2", text: "must: Use active voice. (RULES.md)" }]);
  });

  for (const kind of ["missing", "scope-creep", "wrong"] as const) {
    it(`keeps a Spec finding of kind ${kind}`, () => {
      assert.deepEqual(actionableFindings(review({ spec: [specFinding({ kind })] })), [
        { location: "the whole change", text: `${kind}: The Spec asks for a test.` },
      ]);
    });
  }

  const locations: readonly { readonly name: string; readonly at: Partial<SpecFinding>; readonly expected: string }[] = [
    { name: "a file and a line", at: { file: "pkg/widget/main.txt", line: 7 }, expected: "pkg/widget/main.txt:7" },
    { name: "a file but no line", at: { file: "pkg/widget/main.txt" }, expected: "the whole change" },
    { name: "a line but no file", at: { line: 7 }, expected: "the whole change" },
  ];
  for (const { name, at, expected } of locations) {
    it(`locates a Spec finding with ${name} at ${expected}`, () => {
      assert.deepEqual(
        actionableFindings(review({ spec: [specFinding(at)] })).map((finding) => finding.location),
        [expected],
      );
    });
  }

  it("puts standards findings before Spec findings and keeps the order of each", () => {
    const standards = [standard({ line: 9 }), standard({ line: 2, severity: "should" })];
    const spec = [specFinding({ kind: "wrong", file: "a.txt", line: 1 }), specFinding()];
    assert.deepEqual(
      actionableFindings(review({ spec, standards })).map((finding) => finding.location),
      ["docs/guide.md:9", "docs/guide.md:2", "a.txt:1", "the whole change"],
    );
  });
});

describe("formatFindings", () => {
  const first = { location: "docs/guide.md:3", text: "must: Use active voice. (RULES.md)" };
  const second = { location: "the whole change", text: "missing: The Spec asks for a test." };

  it("returns an empty string for no findings", () => {
    assert.equal(formatFindings([]), "");
  });

  it("numbers one finding from 1", () => {
    assert.equal(formatFindings([first]), "1. docs/guide.md:3 - must: Use active voice. (RULES.md)");
  });

  it("puts each of two findings on its own numbered line", () => {
    assert.equal(
      formatFindings([first, second]),
      "1. docs/guide.md:3 - must: Use active voice. (RULES.md)\n2. the whole change - missing: The Spec asks for a test.",
    );
  });
});
