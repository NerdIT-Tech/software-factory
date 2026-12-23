import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareShadow, readComparisons } from "../closeout/compare.ts";
import { LABELS } from "../shared/labels.ts";
import { writeMarker } from "../shared/marker-comment.ts";
import { FACTORY_LOGIN, recordShadow, type ShadowPayload } from "../shared/trust-shadow.ts";
import { FakeHost, person } from "./fake-host.ts";
import { fixtureConfig } from "./fixture-config.ts";

const RECORD_PREFIX = "<!-- factory-compare:v1 ";

interface Record {
  slice: { decision: string; door: string; tier: string };
  headSha: string;
  outcome: string;
  flags: string[];
  shadowUrl: string;
  prNumber?: number;
  mergedAt?: string | null;
  evidence?: unknown[];
}

const BRANCH = "feature/x";

/** An open pull request whose branch holds one commit that changes `paths`. */
function openPr(host: FakeHost, paths: string[] = ["pkg/a/code.txt"]): number {
  host.commit(BRANCH, "feat: x", Object.fromEntries(paths.map((path) => [path, "x"])));
  return host.addPr({ title: "feat: x", body: "", branch: BRANCH });
}

const headOf = (host: FakeHost, pr: number) => host.prStore.get(pr)?.branch + "@1";

function payload(host: FakeHost, pr: number, overrides: Partial<ShadowPayload> = {}): ShadowPayload {
  return {
    slice: { decision: "merge-approval", door: "two-way", tier: "open" },
    headSha: headOf(host, pr),
    verdict: "approve",
    at: "2026-01-01T00:00:00.000Z",
    reviewUrl: "https://example.invalid/review/1",
    ...overrides,
  };
}

const mergeApproval = (host: FakeHost, pr: number, verdict: "approve" | "withhold") => payload(host, pr, { verdict });
const doorClass = (host: FakeHost, pr: number, verdict: "one-way" | "two-way") => payload(host, pr, { slice: { decision: "door-classification", door: verdict, tier: "open" }, verdict });

/** A person approves and merges the pull request. */
function merge(host: FakeHost, pr: number): void {
  host.approve(pr);
  host.close(pr, true);
}

function recordsOf(host: FakeHost, pr: number): Record[] {
  return host
    .pr(pr)
    .comments.filter((body) => body.startsWith(RECORD_PREFIX))
    .map((body) => JSON.parse(body.slice(RECORD_PREFIX.length, body.lastIndexOf(" -->"))) as Record);
}

function outcomeOf(host: FakeHost, pr: number, decision = "merge-approval"): Record {
  const found = recordsOf(host, pr).find((record) => record.slice.decision === decision);
  return found ?? assert.fail(`no ${decision} record`);
}

async function compare(host: FakeHost, pr: number): Promise<string> {
  const result = await compareShadow(host, fixtureConfig, pr);
  assert.equal(host.agentCalls.length, 0);
  return result;
}

describe("comparing a merge-approval shadow verdict with the person's decision", () => {
  it("records a match when the factory would merge and a person approves and merges", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    await compare(host, pr);
    const record = outcomeOf(host, pr);
    assert.equal(record.outcome, "match");
    assert.deepEqual(record.flags, []);
    assert.equal(record.headSha, headOf(host, pr));
    assert.deepEqual(record.slice, { decision: "merge-approval", door: "two-way", tier: "open" });
    assert.match(record.shadowUrl, /#issuecomment-/);
  });

  it("records a match when the factory would not merge and a person closes the pull request", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.close(pr, false);
    await recordShadow(host, pr, [mergeApproval(host, pr, "withhold")]);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr).outcome, "match");
  });

  it("records an unsafe miss when the factory would merge and a person closes the pull request", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.close(pr, false);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr).outcome, "unsafe-miss");
  });

  it("records a cautious miss when the factory would not merge and a person merges", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "withhold")]);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr).outcome, "cautious-miss");
  });

  it("records no verdict for a silent merge", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.close(pr, true);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr).outcome, "no-verdict");
  });

  it("records no verdict for a merge that only a bot approved", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.approve(pr, { login: "github-actions[bot]", person: false });
    host.close(pr, true);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr).outcome, "no-verdict");
  });

  it("records no verdict for an abandoned pull request that the factory or no person closed", async () => {
    for (const closer of [{ login: "github-actions[bot]", person: false }, { login: "", person: false }]) {
      const host = new FakeHost();
      const pr = openPr(host);
      host.close(pr, false, closer);
      await recordShadow(host, pr, [mergeApproval(host, pr, "withhold")]);
      await compare(host, pr);
      assert.equal(outcomeOf(host, pr).outcome, "no-verdict");
    }
  });

  it("records no verdict when the person decided after the marker was visible", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    merge(host, pr);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr).outcome, "no-verdict");
  });

  it("records no verdict for a marker that someone edited", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    const comment = host.pr(pr).commentRecords[0];
    host.editComment(pr, comment?.id ?? "", comment?.body ?? "");
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr).outcome, "no-verdict");
  });

  it("records no verdict for a marker that another identity wrote", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    const body = host.pr(pr).comments[0] ?? "";
    host.pr(pr).commentRecords.length = 0;
    host.pr(pr).comments.length = 0;
    host.addComment(pr, "someone-else", body);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr).outcome, "no-verdict");
  });

  it("records no verdict for a marker that judged an earlier head SHA", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    merge(host, pr);
    await recordShadow(host, pr, [{ ...mergeApproval(host, pr, "approve"), headSha: `${BRANCH}@0` }]);
    await compare(host, pr);
    const record = outcomeOf(host, pr);
    assert.equal(record.outcome, "no-verdict");
    assert.equal(record.headSha, headOf(host, pr));
  });
});

describe("flagging the must-catch misses", () => {
  it("flags a merge on a humanReview path that the factory would merge", async () => {
    const host = new FakeHost();
    const pr = openPr(host, ["config/settings.txt"]);
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    await compare(host, pr);
    const record = outcomeOf(host, pr);
    assert.equal(record.outcome, "match");
    assert.deepEqual(record.flags, ["human-review-merge"]);
  });

  it("flags a merge with a failing required check that the factory would merge", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.pr(pr).requiredChecks = [{ name: "build", workflow: "ci", bucket: "fail", link: "" }];
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    await compare(host, pr);
    assert.deepEqual(outcomeOf(host, pr).flags, ["failing-required-check-merge"]);
  });

  it("flags nothing when the factory would not merge, even on a humanReview path with a failing check", async () => {
    const host = new FakeHost();
    const pr = openPr(host, ["config/settings.txt"]);
    host.pr(pr).requiredChecks = [{ name: "build", workflow: "ci", bucket: "fail", link: "" }];
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "withhold")]);
    await compare(host, pr);
    assert.deepEqual(outcomeOf(host, pr).flags, []);
  });

  it("flags a two-way classification where a person's final Door label is one-way", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.addLabel(pr, LABELS.doorOneWay, person("a-person"));
    host.close(pr, true);
    await recordShadow(host, pr, [doorClass(host, pr, "two-way")]);
    await compare(host, pr);
    const record = outcomeOf(host, pr, "door-classification");
    assert.equal(record.outcome, "unsafe-miss");
    assert.deepEqual(record.flags, ["door-misclassified-two-way"]);
  });
});

describe("comparing a Door classification with the person's final Door label", () => {
  it("records a match when the person's label equals the classification", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.addLabel(pr, LABELS.doorTwoWay, person("a-person"));
    host.close(pr, true);
    await recordShadow(host, pr, [doorClass(host, pr, "two-way")]);
    await compare(host, pr);
    const record = outcomeOf(host, pr, "door-classification");
    assert.equal(record.outcome, "match");
    assert.deepEqual(record.flags, []);
  });

  it("records a cautious miss when the factory classified one-way and the person labeled two-way", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.addLabel(pr, LABELS.doorTwoWay, person("a-person"));
    host.close(pr, true);
    await recordShadow(host, pr, [doorClass(host, pr, "one-way")]);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr, "door-classification").outcome, "cautious-miss");
  });

  it("records no verdict when the factory applied the final Door label", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    await host.prs.editLabels(pr, { add: [LABELS.doorOneWay], remove: [] });
    host.close(pr, true);
    await recordShadow(host, pr, [doorClass(host, pr, "two-way")]);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr, "door-classification").outcome, "no-verdict");
  });

  it("records no verdict when the person labeled after the marker was visible", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    await recordShadow(host, pr, [doorClass(host, pr, "two-way")]);
    host.addLabel(pr, LABELS.doorOneWay, person("a-person"));
    host.close(pr, true);
    await compare(host, pr);
    const record = outcomeOf(host, pr, "door-classification");
    assert.equal(record.outcome, "no-verdict");
    assert.deepEqual(record.flags, []);
  });
});

describe("running the comparison again or on a pull request it can't compare", () => {
  it("writes no new comment on a second run", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.addLabel(pr, LABELS.doorTwoWay, person("a-person"));
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve"), doorClass(host, pr, "two-way")]);
    await compare(host, pr);
    const before = host.pr(pr).comments.length;
    assert.equal(recordsOf(host, pr).length, 2);
    await compare(host, pr);
    assert.equal(host.pr(pr).comments.length, before);
  });

  it("writes nothing and throws when a read fails", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    const before = host.pr(pr).comments.length;
    host.failPrReads = true;
    await assert.rejects(compareShadow(host, fixtureConfig, pr));
    assert.equal(host.pr(pr).comments.length, before);
    assert.equal(host.agentCalls.length, 0);
  });

  it("writes nothing for an open pull request", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    const before = host.pr(pr).comments.length;
    await compare(host, pr);
    assert.equal(host.pr(pr).comments.length, before);
  });
});

describe("recording the pull request, the merge time, and the Evidence", () => {
  it("records the pull request number, the host's merge time, and no Evidence for a merged pull request", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    await compare(host, pr);
    const record = outcomeOf(host, pr);
    const { mergedAt } = await host.prs.times(pr);
    assert.notEqual(mergedAt, undefined);
    assert.equal(record.prNumber, pr);
    assert.equal(record.mergedAt, mergedAt);
    assert.deepEqual(record.evidence, []);
  });

  it("records a null merge time for a pull request that closed without a merge", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.close(pr, false);
    await recordShadow(host, pr, [mergeApproval(host, pr, "withhold")]);
    await compare(host, pr);
    assert.equal(outcomeOf(host, pr).mergedAt, null);
  });

  it("omits the merge time when the host returns none for a merged pull request, so the record decodes as incomplete (R-FACTORY-008)", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    merge(host, pr);
    host.prStore.get(pr)!.mergedAt = undefined;
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    await compare(host, pr);
    assert.equal("mergedAt" in outcomeOf(host, pr), false);
  });
});

describe("reading the comparison records of a pull request", () => {
  it("returns the records that the factory's login wrote and nobody edited", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.addLabel(pr, LABELS.doorTwoWay, person("a-person"));
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve"), doorClass(host, pr, "two-way")]);
    await compare(host, pr);
    const read = await readComparisons(host, pr);
    assert.equal(read.status, "read");
    assert.equal(read.status === "read" ? read.records.length : 0, 2);
    assert.ok(read.status === "read" && read.records.every((entry) => entry.complete && entry.record.prNumber === pr));
  });

  it("drops a record that someone edited and a record that another login wrote", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    host.addLabel(pr, LABELS.doorTwoWay, person("a-person"));
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve"), doorClass(host, pr, "two-way")]);
    await compare(host, pr);
    const door = host.pr(pr).commentRecords.find((comment) => comment.body.includes('"decision":"door-classification"') && comment.body.startsWith(RECORD_PREFIX));
    host.editComment(pr, door?.id ?? "", door?.body ?? "");
    host.addComment(pr, "someone-else", writeMarker(RECORD_PREFIX, outcomeOf(host, pr, "merge-approval")));
    const read = await readComparisons(host, pr);
    assert.equal(read.status, "read");
    const decisions = read.status === "read" ? read.records.map((entry) => entry.record.slice.decision) : [];
    assert.deepEqual(decisions, ["merge-approval"]);
  });

  it("returns a failed read with the reason, never an empty list, when a host read throws", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    merge(host, pr);
    await recordShadow(host, pr, [mergeApproval(host, pr, "approve")]);
    await compare(host, pr);
    host.failPrReads = true;
    const read = await readComparisons(host, pr);
    assert.deepEqual(read, { status: "failed", reason: "the comment read failed" });
  });

  it("decodes a record without prNumber, mergedAt, or evidence as incomplete and doesn't throw", async () => {
    const host = new FakeHost();
    const pr = openPr(host);
    const legacy = { slice: { decision: "merge-approval", door: "two-way", tier: "open" }, headSha: headOf(host, pr), outcome: "match", flags: [], at: "2026-01-01T00:00:00.000Z", shadowUrl: "" };
    host.addComment(pr, FACTORY_LOGIN, writeMarker(RECORD_PREFIX, legacy));
    const read = await readComparisons(host, pr);
    assert.equal(read.status, "read");
    const [entry] = read.status === "read" ? read.records : [];
    assert.equal(read.status === "read" ? read.records.length : 0, 1);
    assert.equal(entry?.complete, false);
    assert.deepEqual(entry?.complete === false ? entry.missing : [], ["prNumber", "mergedAt", "evidence"]);
  });
});
