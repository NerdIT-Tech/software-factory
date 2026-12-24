import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureConfig } from "../test/fixture-config.ts";
import { judgeAddress, type Verdict, type VerdictInput } from "./verdict.ts";

const COMPLETE = "<promise>COMPLETE</promise>";
const DECLINED = "<promise>DECLINED</promise>";

/** Judges a run that is valid in every input except the ones that `varied` replaces. */
function judge(varied: Partial<VerdictInput> = {}): Verdict {
  const valid: VerdictInput = {
    stdout: COMPLETE,
    messages: ["docs: fix review findings\n\nAddress-Round: 1"],
    paths: ["docs/guide.md"],
    trailer: "Address-Round: 1",
  };
  return judgeAddress({ ...valid, ...varied }, fixtureConfig.tiers);
}

const push = (humanReview: boolean): Verdict => ({ push: true, humanReview });
const refuse = (reason: string): Verdict => ({ push: false, reason });

const NO_REASON = "The addresser declined and gave no reason.";
const NO_SIGNAL = "The addresser didn't finish.";
const NO_COMMIT = "The addresser made no commit.";
const NO_TRAILER = "No commit ends with the Address-Round: 1 trailer.";
const NEVER_EDIT = "the run changed never-edit paths, which agents never change: pkg/widget/VERSION";

interface Row {
  readonly name: string;
  readonly varied: Partial<VerdictInput>;
  readonly expected: Verdict;
}

/** Each row varies one input from a valid run. */
const TABLE: Readonly<Record<"signal" | "commit count" | "trailer" | "paths", readonly Row[]>> = {
  signal: [
    { name: "COMPLETE among other output", varied: { stdout: `Fixed both.\n${COMPLETE}\n` }, expected: push(false) },
    { name: "no promise", varied: { stdout: "Fixed both." }, expected: refuse(NO_SIGNAL) },
    { name: "DECLINED with a reason", varied: { stdout: `${DECLINED}<reason>The finding is wrong.</reason>` }, expected: refuse("The finding is wrong.") },
    {
      name: "DECLINED with a padded reason of two lines",
      varied: { stdout: `${DECLINED}\n<reason>\n  The finding is wrong.\nThe rule allows it.\n</reason>` },
      expected: refuse("The finding is wrong.\nThe rule allows it."),
    },
    { name: "DECLINED with no reason", varied: { stdout: DECLINED }, expected: refuse(NO_REASON) },
    { name: "DECLINED with an empty reason", varied: { stdout: `${DECLINED}<reason></reason>` }, expected: refuse(NO_REASON) },
    { name: "DECLINED with a blank reason", varied: { stdout: `${DECLINED}<reason> \n </reason>` }, expected: refuse(NO_REASON) },
    { name: "both promises", varied: { stdout: `${COMPLETE}${DECLINED}<reason>Out of scope.</reason>` }, expected: refuse("Out of scope.") },
  ],
  "commit count": [
    { name: "one commit", varied: {}, expected: push(false) },
    { name: "no commit", varied: { messages: [] }, expected: refuse(NO_COMMIT) },
  ],
  trailer: [
    { name: "the trailer in a commit other than the last one", varied: { messages: ["docs: fix one\n\nAddress-Round: 1", "docs: fix two"] }, expected: push(false) },
    { name: "the trailer with trailing spaces", varied: { messages: ["docs: fix\n\nAddress-Round: 1  "] }, expected: push(false) },
    { name: "no trailer", varied: { messages: ["docs: fix review findings"] }, expected: refuse(NO_TRAILER) },
    { name: "a trailer for round 2", varied: { messages: ["docs: fix\n\nAddress-Round: 2"] }, expected: refuse(NO_TRAILER) },
    { name: "a trailer for round 10", varied: { messages: ["docs: fix\n\nAddress-Round: 10"] }, expected: refuse(NO_TRAILER) },
    { name: "text after the round number", varied: { messages: ["docs: fix\n\nAddress-Round: 1 of 2"] }, expected: refuse(NO_TRAILER) },
    { name: "text before the trailer on its line", varied: { messages: ["docs: fix\n\nSee Address-Round: 1"] }, expected: refuse(NO_TRAILER) },
  ],
  paths: [
    { name: "a path that needs human review", varied: { paths: ["docs/guide.md", "config/app.json"] }, expected: push(true) },
    { name: "a path that doesn't need human review", varied: { paths: ["pkg/widget/main.txt"] }, expected: push(false) },
    { name: "a never-edit path", varied: { paths: ["pkg/widget/VERSION"] }, expected: refuse(NEVER_EDIT) },
    {
      name: "a never-edit path among allowed paths",
      varied: { paths: ["docs/guide.md", "pkg/widget/VERSION", "config/app.json"] },
      expected: refuse(NEVER_EDIT),
    },
  ],
};

describe("judgeAddress", () => {
  for (const [input, rows] of Object.entries(TABLE)) {
    describe(`with the other inputs valid, judges the ${input}`, () => {
      for (const { name, varied, expected } of rows) {
        it(`${expected.push ? "pushes" : "refuses"}: ${name}`, () => {
          assert.deepEqual(judge(varied), expected);
        });
      }
    });
  }

  it("matches the round that the input names", () => {
    const messages = ["docs: fix review findings\n\nAddress-Round: 2"];
    assert.deepEqual(judge({ messages, trailer: "Address-Round: 2" }), push(false));
  });

  it("reports a decline, not the missing commit, when the addresser declined and made no commit", () => {
    assert.deepEqual(judge({ stdout: `${DECLINED}<reason>Out of scope.</reason>`, messages: [] }), refuse("Out of scope."));
  });
});
