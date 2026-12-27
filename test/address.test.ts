import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addressPublish, ADDRESS_REF, type AddressInput } from "../address-review/jobs.ts";
import { branchFor } from "../shared/branch.ts";
import type { AgentRequest } from "../shared/host.ts";
import { LABELS } from "../shared/labels.ts";
import { FACTORY_LOGIN } from "../shared/trust-shadow.ts";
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
    assert.ok((call.workspace.inputs["findings.md"] ?? "") !== "", "the findings reach the agent as input/findings.md");
    assert.match(call.prompt, /`\/run\/address\/input\/findings\.md`/);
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

  describe("the comment when the addresser didn't push a fix", () => {
    const RUN_URL = "https://example.invalid/run/1";

    /** Publishes a round whose addresser printed `stdout` and committed nothing, and returns the comment. */
    async function declinedWith(stdout: string): Promise<string> {
      const host = new FakeHost();
      const pr = docsPr(host);
      const headSha = (await host.prs.view(pr)).headSha;
      const input: AddressInput = { number: pr, branch: host.pr(pr).branch, headSha, findings: "", trailer: "Address-Round: 1" };
      await addressPublish(host, config, { input, stdout, committed: false, runUrl: RUN_URL });
      return host.pr(pr).comments.at(-1) ?? "";
    }

    it("states the decline reason", async () => {
      assert.equal(
        await declinedWith("<promise>DECLINED</promise><reason>The finding is wrong.</reason>"),
        `The addresser didn't push a fix, so a person needs to look. The finding is wrong.\n\nRun: ${RUN_URL}`,
      );
    });

    it("states the default reason when the addresser gave none", async () => {
      assert.equal(
        await declinedWith("<promise>DECLINED</promise>"),
        `The addresser didn't push a fix, so a person needs to look. The addresser declined and gave no reason.\n\nRun: ${RUN_URL}`,
      );
    });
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

  describe("publish after the pull request changed", () => {
    const RUN_URL = "https://example.invalid/run/1";
    const addressPushes = (host: FakeHost) => host.pushes.filter((push) => push.localRef === ADDRESS_REF);
    const lastComment = (host: FakeHost, pr: number) => host.pr(pr).comments.at(-1) ?? "";

    /**
     * Runs round 1 on a docs-only agent pull request. `afterPrepare` runs after the prepare job and
     * before the publish job, as a person's action would. Returns the publish input for a rerun.
     */
    async function roundWith(
      host: FakeHost,
      afterPrepare: (pr: number) => void,
      files: Record<string, string> = { "docs/guide.md": "fixed" },
    ): Promise<{ readonly pr: number; readonly input: AddressInput }> {
      const pr = docsPr(host);
      const headSha = (await host.prs.view(pr)).headSha;
      host.script("reviewer", findings);
      host.script("addresser", (request, fake) => {
        afterPrepare(pr);
        return fixes(files)(request, fake);
      });
      await reviewThenAddress(host, pr);
      return { pr, input: { number: pr, branch: host.pr(pr).branch, headSha, findings: "", trailer: "Address-Round: 1" } };
    }

    /** Runs the publish job again, with the addresser's commit back in the local ref as it stays in the workflow. */
    async function rerun(host: FakeHost, input: AddressInput, files: Record<string, string> = { "docs/guide.md": "fixed" }, runUrl = RUN_URL): Promise<void> {
      host.commit(ADDRESS_REF, `docs: fix review findings\n\n${input.trailer}`, files);
      await addressPublish(host, config, { input, stdout: "<promise>COMPLETE</promise>", committed: true, runUrl });
    }

    const stops: readonly { readonly name: string; readonly change: (host: FakeHost, pr: number) => void; readonly pattern: RegExp; readonly handoff: boolean }[] = [
      { name: "a one-way door", change: (host, pr) => { host.addLabel(pr, LABELS.doorOneWay, { login: "a-person", person: true }); }, pattern: /one-way door/, handoff: true },
      { name: "a closed pull request", change: (host, pr) => { host.close(pr, false); }, pattern: /isn't open/, handoff: false },
      { name: "a moved head", change: (host, pr) => { host.commit(host.pr(pr).branch, "docs: a person's fix", { "docs/other.md": "mine" }, "someone@example.invalid"); }, pattern: /branch changed/, handoff: true },
    ];

    for (const stop of stops) {
      it(`doesn't push after ${stop.name} and comments with the reason`, async () => {
        const host = new FakeHost();
        const { pr } = await roundWith(host, (number) => { stop.change(host, number); });
        assert.equal(addressPushes(host).length, 0);
        assert.equal(host.pr(pr).labels.includes(LABELS.needsHuman), stop.handoff);
        assert.match(lastComment(host, pr), stop.pattern);
      });

      it(`repeats nothing when it reruns after ${stop.name}`, async () => {
        const host = new FakeHost();
        const { pr, input } = await roundWith(host, (number) => { stop.change(host, number); });
        const comments = host.pr(pr).comments.length;
        const events = host.pr(pr).labelEvents.length;
        await rerun(host, input);
        assert.equal(addressPushes(host).length, 0);
        assert.equal(host.pr(pr).comments.length, comments);
        assert.equal(host.pr(pr).labelEvents.length, events);
      });

      it(`posts the stop comment again after ${stop.name} when only a person's or an edited comment holds its text`, async () => {
        const host = new FakeHost();
        const { pr, input } = await roundWith(host, (number) => { stop.change(host, number); });
        const record = host.pr(pr).commentRecords.at(-1);
        assert.ok(record !== undefined);
        host.editComment(pr, record.id, record.body);
        host.addComment(pr, "a-person", record.body);
        const before = host.pr(pr).comments.length;
        await rerun(host, input);
        assert.equal(host.pr(pr).comments.length, before + 1);
        assert.match(lastComment(host, pr), stop.pattern);
        assert.equal(host.pr(pr).commentRecords.at(-1)?.author, FACTORY_LOGIN);
        await rerun(host, input);
        assert.equal(host.pr(pr).comments.length, before + 1);
      });
    }

    it("comments again when a later run stops in the same round for another reason", async () => {
      const host = new FakeHost();
      const { pr, input } = await roundWith(host, (number) => { host.commit(host.pr(number).branch, "docs: a person's fix", { "docs/other.md": "mine" }, "someone@example.invalid"); });
      assert.match(lastComment(host, pr), /branch changed/);
      const comments = host.pr(pr).comments.length;
      host.addLabel(pr, LABELS.doorOneWay, { login: "a-person", person: true });
      const next = { ...input, headSha: (await host.prs.view(pr)).headSha };
      // The second run's link starts with the first run's link, so a match on part of a link would hide the comment.
      const nextUrl = `${RUN_URL}2`;
      await rerun(host, next, undefined, nextUrl);
      assert.equal(host.pr(pr).comments.length, comments + 1);
      assert.match(lastComment(host, pr), /round 1\. The pull request is a one-way door\./);
      await rerun(host, next, undefined, nextUrl);
      assert.equal(host.pr(pr).comments.length, comments + 1);
      await rerun(host, input);
      assert.equal(host.pr(pr).comments.length, comments + 1);
      assert.equal(addressPushes(host).length, 0);
    });

    it("states every reason that applies in one comment", async () => {
      const host = new FakeHost();
      const { pr } = await roundWith(host, (number) => {
        host.addLabel(number, LABELS.doorOneWay, { login: "a-person", person: true });
        host.close(number, false);
      });
      assert.equal(host.pr(pr).comments.filter((body) => body.includes("stopped before it pushed")).length, 1);
      assert.match(lastComment(host, pr), /one-way door.*isn't open/s);
    });

    it("finishes only the comment when it reruns after a push", async () => {
      const host = new FakeHost();
      const { pr, input } = await roundWith(host, () => undefined);
      assert.equal(addressPushes(host).length, 1);
      const comments = host.pr(pr).comments.length;
      const events = host.pr(pr).labelEvents.length;
      await rerun(host, input);
      assert.equal(addressPushes(host).length, 1);
      assert.equal(host.pr(pr).comments.length, comments);
      assert.equal(host.pr(pr).labelEvents.length, events);
      assert.ok(!host.pr(pr).labels.includes(LABELS.needsHuman));
      // The first run died before it commented.
      host.pr(pr).comments.pop();
      host.pr(pr).commentRecords.pop();
      await rerun(host, input);
      assert.equal(addressPushes(host).length, 1);
      assert.equal(host.pr(pr).comments.length, comments);
      assert.match(lastComment(host, pr), /pushed a fix for round 1/);
      assert.ok(!host.pr(pr).labels.includes(LABELS.needsHuman));
    });

    it("doesn't count a person's or an edited comment as the posted comment", async () => {
      const host = new FakeHost();
      const { pr, input } = await roundWith(host, () => undefined);
      const record = host.pr(pr).commentRecords.at(-1);
      assert.ok(record !== undefined);
      const before = host.pr(pr).comments.length;
      host.editComment(pr, record.id, record.body);
      await rerun(host, input);
      assert.equal(host.pr(pr).comments.length, before + 1);
      assert.equal(host.pr(pr).commentRecords.at(-1)?.author, FACTORY_LOGIN);
      // Only a person's comment holds the text now.
      host.pr(pr).comments.splice(-2);
      host.pr(pr).commentRecords.splice(-2);
      host.addComment(pr, "a-person", record.body);
      await rerun(host, input);
      assert.equal(host.pr(pr).comments.length, before + 1);
      assert.equal(host.pr(pr).commentRecords.at(-1)?.author, FACTORY_LOGIN);
      assert.equal(addressPushes(host).length, 1);
    });

    it("adds the human-review label once, and a rerun finishes it when it is missing", async () => {
      const host = new FakeHost();
      const files = { "docs/guide.md": "fixed", "RULES.md": "changed" };
      const { pr, input } = await roundWith(host, () => undefined, files);
      const added = () => host.pr(pr).labelEvents.filter((event) => event.label === LABELS.humanReview && event.action === "added").length;
      assert.equal(added(), 1);
      await rerun(host, input, files);
      assert.equal(added(), 1);
      host.pr(pr).labels.splice(host.pr(pr).labels.indexOf(LABELS.humanReview), 1);
      await rerun(host, input, files);
      assert.equal(added(), 2);
      assert.equal(addressPushes(host).length, 1);
    });
  });
});
