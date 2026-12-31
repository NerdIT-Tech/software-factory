import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { branchFor } from "../shared/branch.ts";
import { LABELS } from "../shared/labels.ts";
import { FakeHost } from "../test/fake-host.ts";
import { closeout } from "./jobs.ts";
import { checkCatalog } from "../test/message-catalog.ts";

describe("the closeout comment", () => {
  it("tells a person that the pull request closed without merging", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "x", body: "x", labels: [LABELS.prOpen] });
    const branch = branchFor(issue);
    const pr = host.addPr({ title: "x", body: `Closes #${issue}.`, branch });
    host.pr(pr).state = "CLOSED";
    await closeout(host, { prNumber: pr, branch, merged: false });
    assert.deepEqual(host.issue(issue).comments, [`Pull request #${pr} closed without merging, so a person decides what happens next.`]);
  });
});

describe("the closeout message catalog", () => {
  checkCatalog("closeout", "closeoutMessage");
});
