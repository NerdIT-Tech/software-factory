import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { branchFor } from "../shared/branch.ts";
import { LABELS } from "../shared/labels.ts";
import { readShadow } from "../shared/trust-shadow.ts";
import { FakeHost } from "./fake-host.ts";
import { fixtureConfig as config } from "./fixture-config.ts";
import { reviewPrepare } from "../pr-review/jobs.ts";
import { runReview } from "./harness.ts";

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
