import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { branchFor } from "../shared/branch.ts";
import { LABELS } from "../shared/labels.ts";
import { STORY_MARKER } from "../shared/relationships.ts";
import { FACTORY_LOGIN, readShadow } from "../shared/trust-shadow.ts";
import { FakeHost } from "./fake-host.ts";
import { fixtureConfig as config } from "./fixture-config.ts";
import { reviewPrepare } from "../pr-review/jobs.ts";
import { rerunReviewPublish, runReview } from "./harness.ts";

type Door = "one-way" | "two-way";

/** A scripted reviewer answer. */
function verdict(door: Door, options: { standards?: number; reason?: string } = {}) {
  return () => ({
    summary: "Looks fine.",
    door: { kind: door, reason: options.reason ?? "" },
    standards: Array.from({ length: options.standards ?? 0 }, (_, index) => ({
      file: "pkg/widget/main.txt",
      line: 1,
      severity: "should",
      body: `Fix thing ${index + 1}.`,
      rule: "RULES.md",
    })),
    spec: [],
    specSource: "issue #1",
  });
}

/** An agent pull request on the branch that `branchFor` returns for the issue that changes `files`. */
function agentPr(host: FakeHost, files: Record<string, string>): number {
  const issue = host.addIssue({ title: "Make it fast", body: "## Acceptance criteria\n- [ ] fast", labels: [LABELS.prOpen] });
  host.commit(branchFor(issue), "feat: build it", files);
  return host.addPr({ title: "feat(widget): make it fast", body: `Closes #${issue}.`, branch: branchFor(issue), author: "factory-app" });
}

function passingChecks(host: FakeHost, pr: number): void {
  host.pr(pr).checks = [{ name: "widget (unit)", workflow: "ci", bucket: "pass", link: "https://example.invalid/c/1" }];
}

describe("the review flow", () => {
  it("posts a two-way review and dispatches the addresser for actionable findings", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("two-way", { standards: 1 }));
    await runReview(host, config, pr);
    assert.match(host.pr(pr).reviews[0]?.body ?? "", /Door: two-way/);
    assert.deepEqual(host.pr(pr).labels, [LABELS.doorTwoWay]);
    const dispatches = host.takeDispatches();
    assert.equal(dispatches[0]?.workflow, "factory-address-review.yml");
    assert.equal(dispatches[0].inputs["pr"], String(pr));
  });

  it("lets a door rule make the change one-way even when the reviewer says two-way, and never runs the addresser", async () => {
    const host = new FakeHost();
    host.baseTree = { "pkg/widget/name.txt": "widget" };
    const pr = agentPr(host, { "pkg/widget/name.txt": "gizmo" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("two-way", { standards: 1 }));
    await runReview(host, config, pr);
    assert.ok(host.pr(pr).labels.includes(LABELS.doorOneWay));
    assert.ok(host.pr(pr).labels.includes(LABELS.needsHuman));
    assert.match(host.pr(pr).reviews[0]?.body ?? "", /renames the component/);
    assert.deepEqual(host.takeDispatches(), []);
  });

  it("lets the reviewer raise the door to one-way", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("one-way", { reason: "It changes a default." }));
    await runReview(host, config, pr);
    assert.ok(host.pr(pr).labels.includes(LABELS.doorOneWay));
    assert.match(host.pr(pr).reviews[0]?.body ?? "", /It changes a default/);
  });

  it("makes a human-review change one-way and marks it for human review", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "config/settings.txt": "x" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("two-way"));
    await runReview(host, config, pr);
    assert.ok(host.pr(pr).labels.includes(LABELS.doorOneWay));
    assert.ok(host.pr(pr).labels.includes(LABELS.humanReview));
  });

  const SUPERSEDED_NOTE = "The reviewer judged this change two-way. The rules above raised the door to one-way, so the door above applies.";

  it("says that the door above applies when the rules raise a door that the reviewer judged two-way", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "config/settings.txt": "x" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("two-way"));
    await runReview(host, config, pr);
    const body = host.pr(pr).reviews[0]?.body ?? "";
    const heading = body.indexOf("**Door: one-way.**");
    const note = body.indexOf(SUPERSEDED_NOTE);
    const summary = body.indexOf("Looks fine.");
    assert.ok(heading >= 0, "the body has the one-way heading");
    assert.ok(note > heading, "the note comes after the heading");
    assert.ok(summary > note, "the summary comes after the note");
  });

  it("adds no note when the door is two-way", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("two-way"));
    await runReview(host, config, pr);
    assert.ok(!(host.pr(pr).reviews[0]?.body ?? "").includes(SUPERSEDED_NOTE));
  });

  it("adds no note when the reviewer answers one-way", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("one-way", { reason: "It changes a default." }));
    await runReview(host, config, pr);
    assert.ok(!(host.pr(pr).reviews[0]?.body ?? "").includes(SUPERSEDED_NOTE));
  });

  it("counts a failing check as an unmet criterion and tells the reviewer", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    host.pr(pr).checks = [
      { name: "widget (unit)", workflow: "ci", bucket: "fail", link: "https://example.invalid/c/2" },
      { name: "spelling", workflow: "lint", bucket: "fail", link: "https://example.invalid/c/3" },
    ];
    host.script("reviewer", verdict("two-way"));
    await runReview(host, config, pr);
    const call = host.agentCalls[0];
    assert.match(call?.workspace?.inputs["checks.md"] ?? "", /widget \(unit\)/);
    assert.doesNotMatch(call?.prompt ?? "", /widget \(unit\)/);
    assert.deepEqual(call?.workspace?.skills, ["software-factory:review-change", "software-factory:writing-standard"]);
    assert.deepEqual(Object.keys(call.workspace.inputs).sort(), ["checks.md", "pull-request.md", "spec.md"]);
    assert.match(call.prompt, /`\/run\/review\/input\/spec\.md`/);
    const body = host.pr(pr).reviews[0]?.body ?? "";
    assert.match(body, /\*\*missing\*\*.*widget \(unit\)/);
    assert.doesNotMatch(body, /spelling/);
    assert.equal(host.takeDispatches()[0]?.workflow, "factory-address-review.yml");
  });

  it("gives the reviewer the factory's comments on the linked issue and not a person's", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    const issue = host.pr(pr).body.match(/#(\d+)/)?.[1];
    host.issue(Number(issue)).comments.push("FACTORY-NOTE");
    host.issue(Number(issue)).commentAuthors.push("github-actions");
    host.addPersonComment(Number(issue), "STRANGER-NOTE", "a-stranger");
    const prepared = await reviewPrepare(host, config, { prNumber: pr });
    assert.ok(prepared.go);
    assert.match(prepared.info.specContext, /FACTORY-NOTE/);
    assert.doesNotMatch(prepared.info.specContext, /STRANGER-NOTE/);
  });

  it("gives the reviewer no spec when the pull request links no issue", async () => {
    const host = new FakeHost();
    host.commit("feature", "feat: build it", { "pkg/widget/main.txt": "v2" });
    const pr = host.addPr({ title: "feat(widget): make it fast", body: "No link.", branch: "feature", author: "factory-app" });
    passingChecks(host, pr);
    const prepared = await reviewPrepare(host, config, { prNumber: pr });
    assert.ok(prepared.go);
    assert.equal(prepared.info.specContext, "none");
  });

  it("counts a check that never finishes as an unmet criterion", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    host.pr(pr).checks = [{ name: "widget (unit)", workflow: "ci", bucket: "pending", link: "https://example.invalid/c/4" }];
    host.script("reviewer", verdict("two-way"));
    await runReview(host, config, pr);
    assert.match(host.pr(pr).reviews[0]?.body ?? "", /\*\*missing\*\*.*didn't finish/);
  });

  it("reviews the first time at high effort and later at medium", async () => {
    const host = new FakeHost();
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("two-way"), verdict("two-way"));
    await runReview(host, config, pr);
    await runReview(host, config, pr);
    assert.deepEqual(
      host.agentCalls.map((call) => call.setting.effort),
      ["high", "medium"],
    );
  });

  it("reviews a person's pull request but never addresses it", async () => {
    const host = new FakeHost();
    host.commit("fix-widget", "fix: widget", { "pkg/widget/main.txt": "v2" }, "someone@example.invalid");
    const pr = host.addPr({ title: "fix(widget): widget", body: "", branch: "fix-widget" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("two-way", { standards: 2 }));
    await runReview(host, config, pr);
    assert.equal(host.pr(pr).reviews.length, 1);
    assert.deepEqual(host.takeDispatches(), []);
  });

  for (const [what, change] of [
    ["a draft", { draft: true }],
    ["a fork", { headRepository: "someone/fork" }],
    ["a bot", { author: "dependabot[bot]" }],
  ] as const) {
    it(`skips ${what}`, async () => {
      const host = new FakeHost();
      const pr = host.addPr({ title: "x", body: "", branch: "x", ...change });
      await runReview(host, config, pr);
      assert.deepEqual(host.agentCalls, []);
      assert.equal(host.pr(pr).reviews.length, 0);
    });
  }

  it("keeps every finding when GitHub rejects the inline comments", async () => {
    const host = new FakeHost();
    host.rejectInlineComments = true;
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("two-way", { standards: 1 }));
    await runReview(host, config, pr);
    assert.match(host.pr(pr).reviews[0]?.body ?? "", /Fix thing 1/);
  });

  describe("the shadow verdicts (R-FACTORY-008)", () => {
    async function recorded(host: FakeHost, pr: number) {
      const read = await readShadow(host, pr);
      return read.status === "read" ? read : assert.fail("the read failed");
    }

    const summary = "Summary text SECRET-SUMMARY.";
    const reason = "Door reason SECRET-REASON.";
    const secretReview = (door: Door) => () => ({
      summary,
      door: { kind: door, reason },
      standards: [
        { file: "pkg/widget/main.txt", line: 1, severity: "should", body: "Finding text SECRET-FINDING.", rule: "RULES.md" },
        { file: "pkg/widget/main.txt", line: 1, severity: "nit", body: "Nit text SECRET-NIT.", rule: "RULES.md" },
      ],
      spec: [{ kind: "missing", body: "Spec text SECRET-SPEC." }],
      specSource: "issue #1",
    });

    it("records a verdict for merge approval, Door classification, and each finding, each linked to the posted review", async () => {
      const host = new FakeHost();
      const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
      passingChecks(host, pr);
      host.script("reviewer", secretReview("two-way"));
      await runReview(host, config, pr);
      const read = await recorded(host, pr);
      const slices = read.verdicts.map((marker) => [marker.payload.slice.decision, marker.payload.slice.door, marker.payload.verdict]);
      assert.deepEqual(slices, [
        ["merge-approval", "two-way", "withhold"],
        ["door-classification", "two-way", "two-way"],
        ["auto-fix", "two-way", "fix"],
        ["auto-fix", "two-way", "leave"],
        ["auto-fix", "two-way", "fix"],
      ]);
      for (const marker of read.verdicts) {
        assert.equal(marker.payload.headSha, host.pr(pr).reviews[0]?.commitId);
        assert.match(marker.payload.reviewUrl, /pullrequestreview-1$/);
      }
    });

    it("holds no review or finding text in a marker, and no verdict in the review, the inline comments, or the labels", async () => {
      const host = new FakeHost();
      const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
      passingChecks(host, pr);
      host.script("reviewer", secretReview("one-way"));
      await runReview(host, config, pr);
      assert.ok(host.pr(pr).comments.length > 0);
      for (const body of host.pr(pr).comments) {
        assert.doesNotMatch(body, /SECRET|Looks fine/);
        assert.ok(body.startsWith("<!--") && body.endsWith("-->"), "a marker is an HTML comment and nothing else");
      }
      for (const review of host.pr(pr).reviews) {
        assert.doesNotMatch(review.body, /factory-shadow|approve|withhold/);
        for (const comment of review.comments) assert.doesNotMatch(comment.body, /factory-shadow|approve|withhold/);
      }
      for (const label of host.pr(pr).labels) assert.doesNotMatch(label, /shadow|approve|withhold/);
    });

    it("takes the strictest tier among the changed paths", async () => {
      const tierOf = async (files: Record<string, string>) => {
        const host = new FakeHost();
        const pr = agentPr(host, files);
        passingChecks(host, pr);
        host.script("reviewer", verdict("two-way"));
        await runReview(host, config, pr);
        return [...new Set((await recorded(host, pr)).verdicts.map((marker) => marker.payload.slice.tier))];
      };
      assert.deepEqual(await tierOf({ "pkg/widget/VERSION": "2", "config/settings.txt": "x" }), ["neverEdit"]);
      assert.deepEqual(await tierOf({ "config/settings.txt": "x" }), ["humanReview"]);
      assert.deepEqual(await tierOf({ "pkg/widget/main.txt": "v2" }), ["open"]);
    });

    it("writes new entries for a new head SHA and none for a repeat run on the same one", async () => {
      const host = new FakeHost();
      const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
      passingChecks(host, pr);
      host.script("reviewer", verdict("two-way"), verdict("two-way"), verdict("two-way"));
      await runReview(host, config, pr);
      await runReview(host, config, pr);
      assert.equal(host.pr(pr).comments.length, 2);
      host.commit(host.pr(pr).branch, "fix: more", { "pkg/widget/main.txt": "v3" });
      await runReview(host, config, pr);
      const read = await recorded(host, pr);
      assert.equal(host.pr(pr).comments.length, 4);
      assert.equal(read.verdicts.length, 2);
      assert.equal(read.superseded.length, 2);
      assert.equal(new Set(read.verdicts.map((marker) => marker.payload.headSha)).size, 1);
    });

    it("links the markers to the second review when GitHub rejects the inline comments", async () => {
      const host = new FakeHost();
      host.rejectInlineComments = true;
      const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
      passingChecks(host, pr);
      host.script("reviewer", verdict("two-way", { standards: 1 }));
      await runReview(host, config, pr);
      assert.equal(host.pr(pr).reviews.length, 1);
      assert.match((await recorded(host, pr)).verdicts[0]?.payload.reviewUrl ?? "", /pullrequestreview-1$/);
    });
  });
});

describe("publishing a review", () => {
  const DOORS: string[] = [LABELS.doorOneWay, LABELS.doorTwoWay];
  const doorLabels = (host: FakeHost, pr: number) => host.pr(pr).labels.filter((label) => DOORS.includes(label));
  const reviewMarker = (runId: string) => `<!-- factory-review-run:v1 {"runId":"${runId}"} -->`;
  const dispatchMarker = (runId: string) => `<!-- factory-dispatch:v1 {"runId":"${runId}"} -->`;

  /** A pull request with one actionable finding, so a two-way review dispatches the addresser. */
  function actionable(): { host: FakeHost; pr: number } {
    const host = new FakeHost();
    const pr = agentPr(host, { "pkg/widget/main.txt": "v2" });
    passingChecks(host, pr);
    host.script("reviewer", verdict("two-way", { standards: 1 }));
    return { host, pr };
  }

  /** What a run leaves on the host that a second run must not change. */
  function snapshot(host: FakeHost, pr: number) {
    const state = host.pr(pr);
    return structuredClone({ reviews: state.reviews, comments: state.comments, labels: state.labels, labelEvents: state.labelEvents, dispatches: host.dispatches });
  }

  async function shadowCount(host: FakeHost, pr: number): Promise<number> {
    const read = await readShadow(host, pr);
    return read.status === "read" ? read.verdicts.length : assert.fail("the read failed");
  }

  /** Each installs a host that fails its first call to one write, as an outage would, and then lets later calls through. */
  const FAILURES = {
    "before the Shadow write": (host: FakeHost) => {
      const original = host.prs.commentHidden.bind(host.prs);
      let failed = false;
      host.prs.commentHidden = async (number, body) => {
        if (!failed) {
          failed = true;
          throw new Error("the comment write failed");
        }
        await original(number, body);
      };
    },
    "before the label edit": (host: FakeHost) => {
      const original = host.prs.editLabels.bind(host.prs);
      let failed = false;
      host.prs.editLabels = async (number, edit) => {
        if (!failed) {
          failed = true;
          throw new Error("the label write failed");
        }
        await original(number, edit);
      };
    },
    "before the dispatch": (host: FakeHost) => {
      const original = host.dispatch.bind(host);
      let failed = false;
      host.dispatch = async (workflow, inputs) => {
        if (!failed) {
          failed = true;
          throw new Error("the dispatch failed");
        }
        await original(workflow, inputs);
      };
    },
  };

  for (const [name, labels] of [
    ["adds `door: one-way`", [LABELS.doorOneWay]],
    ["adds `door: one-way` while `door: two-way` is live", [LABELS.doorOneWay, LABELS.doorTwoWay]],
  ] as const) {
    it(`keeps only \`door: one-way\` when a person ${name} while the review runs`, async () => {
      const { host, pr } = actionable();
      await runReview(host, config, pr, { beforePublish: () => void host.pr(pr).labels.push(...labels) });
      assert.deepEqual(doorLabels(host, pr), [LABELS.doorOneWay]);
      assert.match(host.pr(pr).reviews[0]?.body ?? "", /Door: one-way/);
      assert.deepEqual(host.takeDispatches(), []);
      const read = await readShadow(host, pr);
      // The Door classification verdict is the reviewer's own call. The other verdicts use the final Door.
      assert.ok(read.status === "read" && read.verdicts.length > 0);
      assert.ok(read.verdicts.filter((marker) => marker.payload.slice.decision !== "door-classification").every((marker) => marker.payload.slice.door === "one-way" && marker.payload.verdict !== "fix"));
      assert.ok(host.pr(pr).labels.includes(LABELS.needsHuman));
    });
  }

  it("records the Shadow verdicts with the final Door when a person adds `door: one-way` after the review posts", async () => {
    const { host, pr } = actionable();
    const postReview = host.prs.postReview.bind(host.prs);
    host.prs.postReview = async (number, review) => {
      const url = await postReview(number, review);
      host.pr(number).labels.push(LABELS.doorOneWay);
      return url;
    };
    await runReview(host, config, pr);
    assert.deepEqual(doorLabels(host, pr), [LABELS.doorOneWay]);
    assert.deepEqual(host.takeDispatches(), []);
    const read = await readShadow(host, pr);
    assert.ok(read.status === "read");
    const doors = read.verdicts.filter((marker) => marker.payload.slice.decision !== "door-classification").map((marker) => [marker.payload.slice.decision, marker.payload.slice.door]);
    assert.deepEqual(doors, [["merge-approval", "one-way"], ["auto-fix", "one-way"]]);
  });

  it("posts, records, labels, and dispatches nothing on a second run for the same review run (R-FACTORY-003)", async () => {
    const { host, pr } = actionable();
    const runId = await runReview(host, config, pr);
    const first = snapshot(host, pr);
    assert.equal(first.dispatches.length, 1);
    await rerunReviewPublish(host, config, runId);
    assert.deepEqual(snapshot(host, pr), first);
  });

  for (const [when, fail] of Object.entries(FAILURES)) {
    it(`finishes the remaining writes and posts no second review when a run failed ${when}`, async () => {
      const { host, pr } = actionable();
      fail(host);
      await assert.rejects(runReview(host, config, pr, { runId: "7" }), /failed/);
      assert.equal(host.pr(pr).reviews.length, 1);
      await rerunReviewPublish(host, config, "7");
      assert.equal(host.pr(pr).reviews.length, 1);
      assert.equal(await shadowCount(host, pr), 3);
      assert.deepEqual(doorLabels(host, pr), [LABELS.doorTwoWay]);
      assert.equal(host.takeDispatches().length, 1);
    });
  }

  it("dispatches the addresser exactly once across two runs of a two-way pull request", async () => {
    const { host, pr } = actionable();
    const runId = await runReview(host, config, pr);
    await rerunReviewPublish(host, config, runId);
    assert.equal(host.takeDispatches().length, 1);
  });

  it("lets a person's review with the marker for this run id leave the factory's review to post (R-FACTORY-008)", async () => {
    const { host, pr } = actionable();
    host.addReview(pr, "a-person", `${reviewMarker("9")}\nForged.`);
    await runReview(host, config, pr, { runId: "9" });
    assert.equal(host.pr(pr).reviews.length, 2);
    assert.equal(host.pr(pr).reviewAuthors[1], FACTORY_LOGIN);
  });

  it("lets a person's comment with the dispatch marker leave the dispatch to run (R-FACTORY-008)", async () => {
    const { host, pr } = actionable();
    host.addComment(pr, "a-person", dispatchMarker("9"));
    await runReview(host, config, pr, { runId: "9" });
    assert.equal(host.takeDispatches().length, 1);
  });

  it("leaves only `door: one-way` and dispatches nothing when a person adds it between a failed run and its rerun", async () => {
    const { host, pr } = actionable();
    FAILURES["before the label edit"](host);
    await assert.rejects(runReview(host, config, pr, { runId: "5" }), /failed/);
    host.pr(pr).labels.push(LABELS.doorOneWay);
    await rerunReviewPublish(host, config, "5");
    assert.deepEqual(doorLabels(host, pr), [LABELS.doorOneWay]);
    assert.deepEqual(host.takeDispatches(), []);
    assert.equal(host.pr(pr).reviews.length, 1);
    assert.match(host.pr(pr).reviews[0]?.body ?? "", /Door: two-way/);
  });
});

describe("the text that the review posts", () => {
  type Finding = { file: string; line: number; severity: "must" | "should" | "nit"; body: string; rule: string };
  type Spec = { kind: "missing" | "scope-creep" | "wrong"; body: string; file?: string; line?: number };

  /** Posts a review for a change that touches `files`, and returns the host and the pull request. */
  async function post(options: { door?: Door; reason?: string; standards?: Finding[]; spec?: Spec[]; specSource?: string; checks?: "none" | "pass" | "fail" | "cancel" | "pending" | "silent"; files?: Record<string, string>; rejectInline?: boolean }) {
    const host = new FakeHost();
    host.rejectInlineComments = options.rejectInline ?? false;
    const pr = agentPr(host, options.files ?? { "pkg/widget/main.txt": "v2" });
    const bucket = options.checks ?? "pass";
    host.pr(pr).checks = bucket === "silent" ? [] : [{ name: "widget (unit)", workflow: "ci", bucket: bucket === "none" ? "pass" : bucket, link: "https://example.invalid/c/1" }];
    host.script("reviewer", () => ({
      summary: "Looks fine.",
      door: { kind: options.door ?? "two-way", reason: options.reason ?? "" },
      standards: options.standards ?? [],
      spec: options.spec ?? [],
      specSource: options.specSource ?? "issue #1",
    }));
    await runReview(host, config, pr);
    return { host, pr };
  }

  /** The review body that a person reads: the hidden marker lines are left out. */
  function read(host: FakeHost, pr: number): string {
    return (host.pr(pr).reviews[0]?.body ?? "")
      .split("\n")
      .filter((line) => !line.startsWith("<!--"))
      .join("\n")
      .trim();
  }

  const finding = (line: number, body: string, severity: Finding["severity"] = "should"): Finding => ({ file: "pkg/widget/main.txt", line, severity, body, rule: "RULES.md" });
  const TWO_WAY = "**Door: two-way.** You can reverse this change later.";
  const ONE_WAY = "**Door: one-way.** A person decides this change, and the addresser won't edit it.";
  const NOTE = "The reviewer judged this change two-way. The rules above raised the door to one-way, so the door above applies.";

  it("words a two-way review with no findings", async () => {
    const { host, pr } = await post({});
    assert.equal(read(host, pr), `${TWO_WAY}\n\nLooks fine.\n\n## Standards\n\nNo findings.\n\n## Spec\n\nSource: issue #1. No findings.`);
  });

  it("words a one-way review with the reviewer's reason", async () => {
    const { host, pr } = await post({ door: "one-way", reason: "It changes a default." });
    assert.equal(read(host, pr), `${ONE_WAY}\n- the reviewer judged it one-way: It changes a default.\n\nLooks fine.\n\n## Standards\n\nNo findings.\n\n## Spec\n\nSource: issue #1. No findings.`);
  });

  it("words the reasons and the note when the rules raise a door that the reviewer judged two-way", async () => {
    const { host, pr } = await post({ files: { "config/settings.txt": "x" } });
    assert.equal(
      read(host, pr),
      `${ONE_WAY}\n- it touches paths that need human review: config/settings.txt\n\n${NOTE}\n\nLooks fine.\n\n## Standards\n\nNo findings.\n\n## Spec\n\nSource: issue #1. No findings.`,
    );
  });

  it("counts one standards finding in the singular and many in the plural", async () => {
    const one = await post({ standards: [finding(1, "Fix one.")] });
    assert.match(read(one.host, one.pr), /## Standards\n\n1 finding\.\n\n## Spec/);
    const many = await post({ standards: [finding(1, "Fix one."), finding(1, "Fix two.", "nit")] });
    assert.match(read(many.host, many.pr), /## Standards\n\n2 findings\.\n\n## Spec/);
  });

  it("lists a standards finding outside the diff in the body", async () => {
    const { host, pr } = await post({ standards: [finding(99, "Fix far away.", "must")] });
    assert.equal(
      read(host, pr),
      `${TWO_WAY}\n\nLooks fine.\n\n## Standards\n\n1 finding.\n\nFindings on lines outside the diff:\n\n- \`pkg/widget/main.txt:99\` **must** (RULES.md): Fix far away.\n\n## Spec\n\nSource: issue #1. No findings.`,
    );
    assert.deepEqual(host.pr(pr).reviews[0]?.comments, []);
  });

  it("says that the spec axis didn't run when there is no spec", async () => {
    const { host, pr } = await post({ specSource: "none" });
    assert.match(read(host, pr), /## Spec\n\nSource: none\. No spec was available, so this axis didn't run\.$/);
  });

  it("counts spec findings shown inline in the singular and the plural", async () => {
    const one = await post({ spec: [{ kind: "missing", body: "Not done.", file: "pkg/widget/main.txt", line: 1 }] });
    assert.match(read(one.host, one.pr), /## Spec\n\nSource: issue #1\. 1 finding, shown inline\.$/);
    const many = await post({
      spec: [
        { kind: "missing", body: "Not done.", file: "pkg/widget/main.txt", line: 1 },
        { kind: "wrong", body: "Done wrong.", file: "pkg/widget/main.txt", line: 1 },
      ],
    });
    assert.match(read(many.host, many.pr), /## Spec\n\nSource: issue #1\. 2 findings, shown inline\.$/);
  });

  it("lists spec findings that have no visible line in the body", async () => {
    const { host, pr } = await post({
      spec: [
        { kind: "scope-creep", body: "Extra work." },
        { kind: "wrong", body: "Done wrong.", file: "pkg/widget/main.txt", line: 99 },
      ],
    });
    assert.match(read(host, pr), /## Spec\n\nSource: issue #1\.\n\n- \*\*scope-creep\*\*: Extra work\.\n- \*\*wrong\*\*: Done wrong\.$/);
  });

  const UNMET = [
    ["pending", "didn't finish in time"],
    ["fail", "failed"],
    ["cancel", "was cancelled"],
  ] as const;
  for (const [bucket, what] of UNMET) {
    it(`words the finding for a check that ${what}`, async () => {
      const { host, pr } = await post({ checks: bucket });
      assert.match(read(host, pr), new RegExp(`## Spec\\n\\nSource: issue #1\\.\\n\\n- \\*\\*missing\\*\\*: The \`widget \\(unit\\)\` check ${what}, so its acceptance criterion is unmet: https://example\\.invalid/c/1$`));
    });
  }

  it("words the finding for a check that never reported", async () => {
    const { host, pr } = await post({ checks: "silent" });
    assert.match(read(host, pr), /## Spec\n\nSource: issue #1\.\n\n- \*\*missing\*\*: No check from `ci` reported in time, so its acceptance criterion is unmet\.$/);
  });

  it("posts a finding that holds placeholder-shaped text as written", async () => {
    const { host, pr } = await post({
      standards: [finding(1, "Rename {rule} and {severity}."), finding(99, "Rename {rule} here.")],
      spec: [{ kind: "missing", body: "Add {kind} and {file}." }],
    });
    assert.match(read(host, pr), /- `pkg\/widget\/main\.txt:99` \*\*should\*\* \(RULES\.md\): Rename \{rule\} here\./);
    assert.match(read(host, pr), /- \*\*missing\*\*: Add \{kind\} and \{file\}\./);
    assert.equal(host.pr(pr).reviews[0]?.comments[0]?.body, "**should** (RULES.md): Rename {rule} and {severity}.");
  });

  it("puts the inline comments in the body when GitHub rejects them", async () => {
    const { host, pr } = await post({ rejectInline: true, standards: [finding(1, "Fix one.")], spec: [{ kind: "wrong", body: "Done wrong.", file: "pkg/widget/main.txt", line: 1 }] });
    const body = read(host, pr);
    assert.match(body, /\n\nInline comments:\n\n- `pkg\/widget\/main\.txt:1` \*\*should\*\* \(RULES\.md\): Fix one\.\n- `pkg\/widget\/main\.txt:1` \*\*wrong\*\*: Done wrong\.$/);
  });
});

describe("the review message catalog", () => {
  const directory = join(dirname(fileURLToPath(import.meta.url)), "..", "pr-review");
  const entries = Object.entries(JSON.parse(readFileSync(join(directory, "messages.json"), "utf8")) as Record<string, string>);
  const catalog = entries.map(([key]) => key);
  const sources = readdirSync(directory)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => readFileSync(join(directory, name), "utf8"));
  /** The first argument of each `reviewMessage` call, up to its top-level comma or closing parenthesis. */
  const firstArguments = (source: string): string[] =>
    [...source.matchAll(/reviewMessage\(/g)].map((call) => {
      let depth = 0;
      const start = call.index + call[0].length;
      for (let at = start; at < source.length; at++) {
        const char = source[at];
        if (char === "(") depth++;
        if (char === ")" && depth-- === 0) return source.slice(start, at);
        if (char === "," && depth === 0) return source.slice(start, at);
      }
      return source.slice(start);
    });
  /** The keys that the review code asks for: each dotted string literal in the first argument of a `reviewMessage` call. */
  const asked = sources.flatMap(firstArguments).flatMap((argument) => [...argument.matchAll(/"([A-Za-z]+(?:\.[A-Za-z]+)+)"/g)].map((literal) => literal[1] ?? ""));

  it("holds no key that the review code doesn't use", () => {
    assert.deepEqual(
      catalog.filter((key) => !asked.includes(key)),
      [],
    );
  });

  it("lacks no key that the review code asks for", () => {
    assert.deepEqual(
      asked.filter((key) => !catalog.includes(key)),
      [],
    );
  });

  it("holds no door label", () => {
    const labels = Object.values(LABELS);
    assert.deepEqual(
      entries.filter(([, text]) => labels.some((label) => text.includes(label))).map(([key]) => key),
      [],
    );
  });
});

describe("the issue relationship note (R-FACTORY-005)", () => {
  const SPEC_BODY = "<!-- spec-base: abc1234 -->\n## Acceptance criteria\n- [ ] fast";
  const PARENT_SPEC = "<!-- spec-base: abc1234 -->\n## Problem statement\nThe Parent's shared plan.";
  const STORY_SPEC = `${STORY_MARKER}\n${SPEC_BODY}`;

  /** An agent pull request for `issue` whose body is `body`. */
  function prFor(host: FakeHost, issue: number, body: string): number {
    host.commit(branchFor(issue), "feat: build it", { "pkg/widget/main.txt": "v2" });
    const pr = host.addPr({ title: "feat(widget): make it fast", body, branch: branchFor(issue), author: "factory-app" });
    passingChecks(host, pr);
    return pr;
  }

  /** A host with an open issue and an agent pull request that closes it. */
  function setup(issueBody = SPEC_BODY) {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "Make it fast", body: issueBody, labels: [LABELS.prOpen] });
    const pr = prFor(host, issue, `Closes #${issue}.`);
    host.script("reviewer", verdict("two-way"), verdict("two-way"));
    return { host, issue, pr };
  }

  const body = (host: FakeHost, pr: number, index = 0) => host.pr(pr).reviews[index]?.body ?? "";

  it("says that the issue is Waiting on each open Blocker, in the form that the Spec gives", async () => {
    const { host, issue, pr } = setup();
    const first = host.addIssue({ title: "Blocker", body: "x" });
    const second = host.addIssue({ title: "Blocker", body: "x" });
    host.blockedByStore.set(issue, [first, second]);
    await runReview(host, config, pr);
    assert.ok(body(host, pr).includes(`When this review ran, #${issue} was Waiting on #${first}, #${second}.`), body(host, pr));
  });

  it("names the open Blockers of a Story's Parent", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "Parent", body: PARENT_SPEC });
    const blocker = host.addIssue({ title: "Blocker", body: "x" });
    const story = host.addIssue({ title: "Story", body: STORY_SPEC, labels: [LABELS.prOpen] });
    host.parentStore.set(story, parent);
    host.blockedByStore.set(parent, [blocker]);
    const pr = prFor(host, story, `Closes #${story}.`);
    host.script("reviewer", verdict("two-way"));
    await runReview(host, config, pr);
    assert.ok(body(host, pr).includes(`When this review ran, #${story} was Waiting on #${blocker}.`), body(host, pr));
  });

  it("names each Broken dependency, including a Blocker that the factory can't read", async () => {
    const { host, issue, pr } = setup();
    const dropped = host.addIssue({ title: "Dropped", body: "x", state: "closed", closeReason: "not_planned" });
    host.blockedByStore.set(issue, [dropped]);
    host.addUnreadableBlocker(issue);
    await runReview(host, config, pr);
    assert.ok(body(host, pr).includes(`When this review ran, #${issue} had a Broken dependency: #${dropped}, a Blocker that the factory can't read.`), body(host, pr));
  });

  it("writes a Blocker in another repository as owner/name#12 and one in this repository as #12", async () => {
    const { host, issue, pr } = setup();
    const local = host.addIssue({ title: "Local", body: "x" });
    host.blockedByStore.set(issue, [local]);
    const original = host.issues.blockedBy.bind(host.issues);
    host.issues.blockedBy = async (number) => [
      ...(await original(number)),
      { repository: "other-owner/other-repo", number: 12, title: "Elsewhere", body: "x", state: "open", closeReason: undefined },
    ];
    await runReview(host, config, pr);
    assert.ok(body(host, pr).includes(`#${issue} was Waiting on #${local}, other-owner/other-repo#12.`), body(host, pr));
  });

  describe("a Parent", () => {
    /** A Parent with one Story, and a pull request whose body is `text(parent)`. */
    function parentPr(text: (parent: number) => string) {
      const host = new FakeHost();
      const parent = host.addIssue({ title: "Parent", body: PARENT_SPEC, labels: [LABELS.prOpen] });
      const story = host.addIssue({ title: "Story", body: STORY_SPEC });
      host.parentStore.set(story, parent);
      const pr = prFor(host, parent, text(parent));
      host.script("reviewer", verdict("two-way"));
      return { host, parent, pr };
    }

    for (const keyword of ["Closes", "Closes:", "Fixes", "Resolves"]) {
      it(`says that a merge would close the Parent before its Stories when the body says "${keyword}"`, async () => {
        const { host, parent, pr } = parentPr((number) => `${keyword} #${number}.`);
        await runReview(host, config, pr);
        assert.ok(body(host, pr).includes(`When this review ran, #${parent} was a Parent. A merge would close it before its Stories.`), body(host, pr));
      });
    }

    for (const keyword of ["Refs", "Part of"]) {
      it(`adds no Parent line when the body says "${keyword}"`, async () => {
        const { host, pr } = parentPr((number) => `${keyword} #${number}.`);
        await runReview(host, config, pr);
        assert.doesNotMatch(body(host, pr), /was a Parent/);
      });
    }
  });

  it("adds no note for an issue with no relationship, or for a pull request that references no issue", async () => {
    const { host, pr } = setup();
    await runReview(host, config, pr);
    assert.doesNotMatch(body(host, pr), /When this review ran/);
    const bare = new FakeHost();
    bare.commit("fix-widget", "fix: widget", { "pkg/widget/main.txt": "v2" });
    const barePr = bare.addPr({ title: "fix(widget): widget", body: "", branch: "fix-widget" });
    passingChecks(bare, barePr);
    bare.script("reviewer", verdict("two-way"));
    await runReview(bare, config, barePr);
    assert.doesNotMatch(body(bare, barePr), /When this review ran/);
  });

  it("carries the note on the PrInfo that the prepare job returns", async () => {
    const { host, issue, pr } = setup();
    const blocker = host.addIssue({ title: "Blocker", body: "x" });
    host.blockedByStore.set(issue, [blocker]);
    const prepared = await reviewPrepare(host, config, { prNumber: pr });
    assert.ok(prepared.go);
    assert.deepEqual(prepared.info.relationshipNote, [`When this review ran, #${issue} was Waiting on #${blocker}.`]);
  });

  it("computes the note again on a follow-up review", async () => {
    const { host, issue, pr } = setup();
    await runReview(host, config, pr);
    assert.doesNotMatch(body(host, pr, 0), /When this review ran/);
    const blocker = host.addIssue({ title: "Blocker", body: "x" });
    host.blockedByStore.set(issue, [blocker]);
    await runReview(host, config, pr);
    assert.ok(body(host, pr, 1).includes(`#${issue} was Waiting on #${blocker}.`), body(host, pr, 1));
  });

  it("adds no address round, no dispatch, and no label change when the review has no findings", async () => {
    const { host, issue, pr } = setup();
    const blocker = host.addIssue({ title: "Blocker", body: "x" });
    host.blockedByStore.set(issue, [blocker]);
    const plain = setup();
    await runReview(host, config, pr);
    await runReview(plain.host, config, plain.pr);
    assert.deepEqual(host.takeDispatches(), []);
    assert.deepEqual(host.pr(pr).labels, plain.host.pr(plain.pr).labels);
    assert.deepEqual(host.issue(issue).labels, [LABELS.prOpen]);
    const prepared = await reviewPrepare(host, config, { prNumber: pr });
    assert.ok(prepared.go);
    assert.equal(prepared.info.addressRounds, 0);
  });

  it("gives the reviewer a Story's Parent Spec and the other Stories", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "The Parent", body: PARENT_SPEC });
    const story = host.addIssue({ title: "This Story", body: STORY_SPEC, labels: [LABELS.prOpen] });
    const sibling = host.addIssue({ title: "Sibling Story", body: STORY_SPEC });
    for (const number of [story, sibling]) host.parentStore.set(number, parent);
    const pr = prFor(host, story, `Closes #${story}.`);
    host.script("reviewer", verdict("two-way"));
    await runReview(host, config, pr);
    const spec = host.agentCalls[0]?.workspace?.inputs["spec.md"] ?? "";
    assert.ok(spec.includes("<parent>"), spec);
    assert.ok(spec.includes("The Parent's shared plan."), spec);
    assert.ok(spec.includes(`#${sibling} Sibling Story (open)`), spec);
  });

  it("fails the prepare job when a relationship read fails", async () => {
    const { host, pr } = setup();
    host.failRelationshipReads = true;
    await assert.rejects(reviewPrepare(host, config, { prNumber: pr }), /relationship read failed/);
  });
});
