import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { branchFor } from "../shared/branch.ts";
import type { AgentRequest } from "../shared/host.ts";
import { LABELS } from "../shared/labels.ts";
import { FakeHost } from "./fake-host.ts";
import { fixtureConfig as config } from "./fixture-config.ts";
import { runAddress, runReview } from "./harness.ts";

const findings = () => ({
  summary: "Two problems.",
  door: { kind: "two-way", reason: "" },
  standards: [{ file: "docs/guide.md", line: 1, severity: "must", body: "Use active voice.", rule: "RULES.md" }],
  spec: [],
  specSource: "issue #1",
});

const clean = () => ({ summary: "Done.", door: { kind: "two-way", reason: "" }, standards: [], spec: [], specSource: "issue #1" });

/** A scripted addresser that commits `files` with the round trailer from its prompt. */
function fixes(files: Record<string, string> = { "docs/guide.md": "fixed" }, trailer = true) {
  return (request: AgentRequest, host: FakeHost) => {
    const round = /Address-Round: \d+/.exec(request.prompt)?.[0] ?? "";
    host.commit("address-result", `docs: fix review findings${trailer ? `\n\n${round}` : ""}`, files);
    return "<promise>COMPLETE</promise>";
  };
}

/** A docs-only agent pull request with passing checks. */
function docsPr(host: FakeHost): number {
  const issue = host.addIssue({ title: "Document it", body: "## Acceptance criteria\n- [ ] documented", labels: [LABELS.prOpen] });
  host.commit(branchFor(issue), "docs: document it", { "docs/guide.md": "draft" });
  const pr = host.addPr({ title: "docs(tooling): document it", body: `Closes #${issue}.`, branch: branchFor(issue), author: "factory-app" });
  host.pr(pr).checks = [{ name: "lint", workflow: "ci", bucket: "pass", link: "https://example.invalid/c/1" }];
  return pr;
}

/** Runs one review and, when it dispatched the addresser, that address round. Returns whether a round ran. */
async function reviewThenAddress(host: FakeHost, pr: number): Promise<boolean> {
  const run = await runReview(host, config, pr);
  const dispatch = host.takeDispatches().find((entry) => entry.workflow === "factory-address-review.yml");
  if (dispatch === undefined) return false;
  assert.equal(dispatch.inputs["review_run"], run);
  await runAddress(host, config, { pr, reviewRun: run });
  return true;
}

describe("the address flow", () => {
  it("fixes a two-way docs change in one commit and pushes it to the pull request", async () => {
    const host = new FakeHost();
    const pr = docsPr(host);
    host.script("reviewer", findings, clean);
    host.script("addresser", fixes());
    assert.equal(await reviewThenAddress(host, pr), true);
    assert.deepEqual(host.pushes.at(-1), { localRef: "address-result", branch: host.pr(pr).branch });
    assert.match(host.pr(pr).comments.at(-1) ?? "", /round 1/);
    assert.equal(host.agentCalls.find((call) => call.role === "addresser")?.setting.effort, "medium");
    const call = host.agentCalls.find((entry) => entry.role === "addresser");
    assert.deepEqual(call?.workspace?.skills, ["mattpocock-skills:tdd", "software-factory:writing-standard"]);
    assert.ok((call?.workspace?.inputs["findings.md"] ?? "") !== "", "the findings reach the agent as input/findings.md");
    assert.match(call?.prompt ?? "", /`\/run\/address\/input\/findings\.md`/);
    assert.equal(await reviewThenAddress(host, pr), false);
    assert.ok(!host.pr(pr).labels.includes(LABELS.needsHuman));
  });

  it("stops after two rounds and hands the third to a person", async () => {
    const host = new FakeHost();
    const pr = docsPr(host);
    host.script("reviewer", findings, findings, findings);
    host.script("addresser", fixes(), fixes());
    assert.equal(await reviewThenAddress(host, pr), true);
    assert.equal(await reviewThenAddress(host, pr), true);
    assert.equal(await reviewThenAddress(host, pr), false);
    assert.equal(host.agentCalls.filter((call) => call.role === "addresser").length, 2);
    assert.ok(host.pr(pr).labels.includes(LABELS.needsHuman));
    assert.equal(host.pr(pr).comments.filter((body) => body.includes("pushed a fix")).length, 2);
  });

  it("never runs on a one-way door", async () => {
    const host = new FakeHost();
    host.baseTree = { "pkg/widget/name.txt": "widget" };
    const issue = host.addIssue({ title: "Rename", body: "x", labels: [LABELS.prOpen] });
    host.commit(branchFor(issue), "feat: rename", { "pkg/widget/name.txt": "gizmo" });
    const pr = host.addPr({ title: "feat(widget): rename", body: `Closes #${issue}.`, branch: branchFor(issue), author: "factory-app" });
    host.pr(pr).checks = [{ name: "unit", workflow: "ci", bucket: "pass", link: "https://example.invalid/c/1" }];
    host.script("reviewer", findings);
    assert.equal(await reviewThenAddress(host, pr), false);
    assert.equal(host.agentCalls.filter((call) => call.role === "addresser").length, 0);
    assert.ok(host.pr(pr).labels.includes(LABELS.needsHuman));
  });

  it("refuses to push a round whose commit lacks the round trailer", async () => {
    const host = new FakeHost();
    const pr = docsPr(host);
    host.script("reviewer", findings);
    host.script("addresser", fixes(undefined, false));
    await reviewThenAddress(host, pr);
    assert.ok(!host.pushes.some((push) => push.localRef === "address-result"));
    assert.ok(host.pr(pr).labels.includes(LABELS.needsHuman));
    assert.match(host.pr(pr).comments.at(-1) ?? "", /Address-Round: 1/);
  });

  it("refuses to push a round that changes a never-edit path", async () => {
    const host = new FakeHost();
    const pr = docsPr(host);
    host.script("reviewer", findings);
    host.script("addresser", fixes({ "docs/guide.md": "fixed", "pkg/widget/VERSION": "2" }));
    await reviewThenAddress(host, pr);
    assert.ok(!host.pushes.some((push) => push.localRef === "address-result"));
    assert.match(host.pr(pr).comments.at(-1) ?? "", /pkg\/widget\/VERSION/);
  });

  it("skips a round when the branch moved after the review", async () => {
    const host = new FakeHost();
    const pr = docsPr(host);
    host.script("reviewer", findings);
    const run = await runReview(host, config, pr);
    host.takeDispatches();
    host.commit(host.pr(pr).branch, "docs: a person's fix", { "docs/guide.md": "mine" }, "someone@example.invalid");
    await runAddress(host, config, { pr, reviewRun: run });
    assert.equal(host.agentCalls.filter((call) => call.role === "addresser").length, 0);
  });
});
