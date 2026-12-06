import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { closeout } from "../closeout/jobs.ts";
import { branchFor } from "../shared/branch.ts";
import { LABELS } from "../shared/labels.ts";
import { stageOf } from "../shared/lifecycle.ts";
import { FakeHost } from "./fake-host.ts";

function agentPr(host: FakeHost): { issue: number; pr: number; branch: string } {
  const issue = host.addIssue({ title: "x", body: "x", labels: [LABELS.prOpen, LABELS.candidate] });
  const branch = branchFor(issue);
  const pr = host.addPr({ title: "x", body: `Closes #${issue}.`, branch });
  return { issue, pr, branch };
}

describe("the closeout flow", () => {
  it("clears the issue's labels when its pull request merges", async () => {
    const host = new FakeHost();
    const { issue, pr, branch } = agentPr(host);
    host.pr(pr).state = "MERGED";
    await closeout(host, { prNumber: pr, branch, merged: true });
    assert.deepEqual(host.issue(issue).labels, []);
    assert.equal(host.agentCalls.length, 0);
  });

  it("blocks the issue when its pull request closes without merging", async () => {
    const host = new FakeHost();
    const { issue, pr, branch } = agentPr(host);
    host.pr(pr).state = "CLOSED";
    await closeout(host, { prNumber: pr, branch, merged: false });
    assert.equal(stageOf(host.issue(issue).labels), "Blocked");
  });

  it("leaves a person's pull request alone", async () => {
    const host = new FakeHost();
    const { issue } = agentPr(host);
    await closeout(host, { prNumber: 99, branch: `feature/issue-${issue}`, merged: true });
    assert.equal(stageOf(host.issue(issue).labels), "PrOpen");
  });

  it("leaves the issue alone while another pull request for it is open", async () => {
    const host = new FakeHost();
    const { issue, pr, branch } = agentPr(host);
    host.pr(pr).state = "CLOSED";
    host.addPr({ title: "x", body: "", branch });
    await closeout(host, { prNumber: pr, branch, merged: false });
    assert.equal(stageOf(host.issue(issue).labels), "PrOpen");
  });
});
