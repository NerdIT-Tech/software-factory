// The Test support, used as an Adopter uses it: everything from the base comes
// from testing.ts, and the fixture config stands in for the Adopter's own.
// `npm run typecheck` checks the type tests at the end: an unused
// `@ts-expect-error` fails it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addresserReply, branchFor, FakeHost, implementerReply, LABELS, reviewerReply, runAddress, runImplement, runReview, runSpec, specifierReply, stageOf, type Files, type ReviewerFinding } from "../testing.ts";
import { fixtureConfig as config } from "./fixture-config.ts";

/** A Spec from the full template. `criteria` replaces the final acceptance criteria. */
function spec(scope: string, criteria: readonly string[] = config.spec.finalCriteria(scope)): string {
  return [
    "## Problem statement\nIt is slow.",
    "## Solution\nMake it fast.",
    "## User stories\n1. As a user, I want speed, so that I wait less.",
    "## Implementation decisions\n- Cache the result.",
    "## Testing decisions\n- Test the public call.",
    `## Files\n- pkg/${scope}/main.txt\n- tests/${scope}/main.test`,
    `## Acceptance criteria\n${["It is fast.", ...criteria].map((item) => `- [ ] ${item}`).join("\n")}`,
    "## Out of scope\n- Nothing else.",
  ].join("\n\n");
}

const specStart = { eventName: "issues", eventLabel: LABELS.spec } as const;
const implementStart = { eventName: "issues", eventLabel: LABELS.implement } as const;

/** A host with one component on its default branch. */
function newHost(): FakeHost {
  const host = new FakeHost();
  host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/widget/name.txt": "widget", "pkg/gadget/main.txt": "v1" };
  return host;
}

/** An agent pull request that changes `files`, with passing checks. */
function agentPr(host: FakeHost, files: Files): number {
  const issue = host.addIssue({ title: "Change it", body: "x", labels: [LABELS.prOpen] });
  host.commit(branchFor(issue), "docs: change it", files);
  const pr = host.addPr({ title: "docs(tooling): change it", body: `Closes #${issue}.`, branch: branchFor(issue), author: `app/${host.appSlug}` });
  host.pr(pr).checks = [{ name: "lint", workflow: "ci", bucket: "pass", link: "https://example.invalid/c/1" }];
  return pr;
}

const finding: ReviewerFinding = { file: "docs/guide.md", line: 1, severity: "must", body: "Use active voice.", rule: "RULES.md" };

describe("the specifier's reply builder", () => {
  it("answers the spec flow with a Spec that the Repository config accepts", async () => {
    const host = newHost();
    const issue = host.addIssue({ title: "Speed", body: "it is slow", labels: [LABELS.spec] });
    host.script("specifier", specifierReply({ text: spec("widget") }));
    await runSpec(host, config, { ...specStart, issue });
    assert.equal(stageOf(host.issue(issue).labels), "Specced");
    assert.match(host.issue(issue).body, /Cache the result\./);
  });

  it("answers with one Spec for each scope, and names the Issue type of the first", async () => {
    const host = newHost();
    const issue = host.addIssue({ title: "Speed", body: "it is slow", labels: [LABELS.spec] });
    host.script("specifier", specifierReply({ text: spec("widget"), issueType: "Docs" }, { text: spec("gadget") }));
    await runSpec(host, config, { ...specStart, issue });
    assert.equal(host.issue(issue).issueType, "Docs");
    assert.equal(host.issueStore.size, 2);
    assert.match([...host.issueStore.values()].at(-1)?.body ?? "", /pkg\/gadget\/main\.txt/);
  });

  it("answers with a Spec that breaks a rule of the Repository config, and the flow says which", async () => {
    const host = newHost();
    const issue = host.addIssue({ title: "Speed", body: "it is slow", labels: [LABELS.spec] });
    host.script("specifier", specifierReply({ text: spec("widget", []) }));
    await runSpec(host, config, { ...specStart, issue });
    assert.equal(stageOf(host.issue(issue).labels), "Respeccing");
    assert.match(host.issue(issue).comments.at(-1) ?? "", /`make check` passes/);
  });

  it("refuses an Issue type that a reply can't carry", () => {
    assert.throws(() => specifierReply({ text: "x", issueType: 'a "quoted" type' }), /issueType/);
  });
});

describe("the implementer's reply builder", () => {
  it("commits the files to the claimed issue's branch, and the flow opens the pull request", async () => {
    const host = newHost();
    const issue = host.addIssue({ title: "Speed", body: spec("widget"), labels: [LABELS.implement] });
    host.script("implementer", implementerReply({ files: { "pkg/widget/main.txt": "v2", "pkg/widget/name.txt": null }, message: "feat: go faster" }));
    await runImplement(host, config, implementStart);
    const pr = host.prForBranch(branchFor(issue));
    assert.equal(pr?.title, "feat(widget): speed");
    assert.deepEqual(host.pushes.map((push) => push.branch), [branchFor(issue)]);
    const view = await host.prs.view(pr.number);
    assert.deepEqual(view.commits, ["feat: go faster"]);
    const head = host.git.revision(view.headSha);
    assert.equal(await head.readFile("pkg/widget/main.txt"), "v2");
    assert.equal(await head.readFile("pkg/widget/name.txt"), undefined);
  });

  it("finds the issue that the run claimed, although another issue is in progress", async () => {
    const host = newHost();
    host.addIssue({ title: "Other", body: "x", labels: [LABELS.inProgress] });
    const issue = host.addIssue({ title: "Speed", body: spec("widget"), labels: [LABELS.implement] });
    host.script("implementer", implementerReply({ files: { "pkg/widget/main.txt": "v2" } }));
    await runImplement(host, config, implementStart);
    assert.ok(host.prForBranch(branchFor(issue)));
  });
});

describe("the reviewer's reply builder", () => {
  it("reports no findings and a two-way door by default", async () => {
    const host = newHost();
    const pr = agentPr(host, { "docs/guide.md": "draft" });
    host.script("reviewer", reviewerReply());
    await runReview(host, config, pr);
    assert.equal(host.pr(pr).reviews.length, 1);
    assert.ok(host.pr(pr).labels.includes(LABELS.doorTwoWay));
    assert.deepEqual(host.takeDispatches(), []);
  });

  it("raises the door, and gives the reason", async () => {
    const host = newHost();
    const pr = agentPr(host, { "docs/guide.md": "draft" });
    host.script("reviewer", reviewerReply({ summary: "A new default.", oneWay: "It documents a new default.", findings: [finding] }));
    await runReview(host, config, pr);
    assert.ok(host.pr(pr).labels.includes(LABELS.doorOneWay));
    const body = host.pr(pr).reviews[0]?.body ?? "";
    assert.match(body, /A new default\./);
    assert.match(body, /It documents a new default\./);
  });
});

describe("the addresser's reply builder", () => {
  it("fixes each round of the address flow with one commit on the pull request", async () => {
    const host = newHost();
    const pr = agentPr(host, { "docs/guide.md": "draft" });
    host.script("reviewer", reviewerReply({ findings: [finding] }), reviewerReply({ findings: [finding] }));
    host.script("addresser", addresserReply({ files: { "docs/guide.md": "first" } }), addresserReply({ files: { "docs/guide.md": "second" }, message: "docs: try again" }));
    for (const text of ["first", "second"]) {
      const reviewRun = await runReview(host, config, pr);
      assert.deepEqual(host.takeDispatches().map((dispatch) => dispatch.inputs["review_run"]), [reviewRun]);
      await runAddress(host, config, { pr, reviewRun });
      const view = await host.prs.view(pr);
      assert.equal(await host.git.revision(view.headSha).readFile("docs/guide.md"), text);
    }
    assert.equal((await host.prs.view(pr)).commits.length, 3);
    assert.match((await host.prs.view(pr)).commits.at(-1) ?? "", /^docs: try again/);
    assert.deepEqual(host.agentCalls.map((call) => call.role), ["reviewer", "addresser", "reviewer", "addresser"]);
  });

  it("fixes a pull request after the factory refused an earlier round", async () => {
    const host = newHost();
    const refused = agentPr(host, { "docs/guide.md": "draft" });
    const fixed = agentPr(host, { "docs/guide.md": "draft" });
    host.script("reviewer", reviewerReply({ findings: [finding] }), reviewerReply({ findings: [finding] }));
    host.script("addresser", addresserReply({ files: { "pkg/widget/VERSION": "2" } }), addresserReply({ files: { "docs/guide.md": "fixed" } }));
    for (const pr of [refused, fixed]) await runAddress(host, config, { pr, reviewRun: await runReview(host, config, pr) });
    assert.match(host.pr(refused).comments.at(-1) ?? "", /pkg\/widget\/VERSION/);
    assert.deepEqual(host.pushes.map((push) => push.branch), [host.pr(fixed).branch]);
    const view = await host.prs.view(fixed);
    assert.equal(view.commits.length, 2);
    assert.equal(await host.git.revision(view.headSha).readFile("docs/guide.md"), "fixed");
  });
});

describe("a scripted run", () => {
  it("accepts a handler that reads the prompt and returns a raw reply", async () => {
    const host = newHost();
    const pr = agentPr(host, { "docs/guide.md": "draft" });
    let prompt = "";
    host.script("reviewer", (request, fake) => {
      prompt = request.prompt;
      return reviewerReply()(request, fake);
    });
    await runReview(host, config, pr);
    assert.match(prompt, /RULES\.md/);
    assert.equal(host.agentCalls[0]?.prompt, prompt);
  });

  it("says so when a builder's reply runs for another role", async () => {
    const host = newHost();
    const pr = agentPr(host, { "docs/guide.md": "draft" });
    host.script("reviewer", implementerReply({ files: {} }));
    await assert.rejects(runReview(host, config, pr), /implementerReply.*reviewer/);
  });
});

describe("a host that the Test support didn't create", () => {
  it("fails each Flow with a clear error", async () => {
    const copy: FakeHost = Object.assign({}, new FakeHost());
    const created = /`new FakeHost\(\)`/;
    await assert.rejects(runSpec(copy, config, { ...specStart, issue: 1 }), created);
    await assert.rejects(runImplement(copy, config, implementStart), created);
    await assert.rejects(runReview(copy, config, 1), created);
    await assert.rejects(runAddress(copy, config, { pr: 1, reviewRun: "1" }), created);
  });
});

describe("the type of the published FakeHost", () => {
  /** Holds code that only the type check reads. */
  const typeChecked = (...cases: (() => unknown)[]): void => {
    assert.ok(cases.length > 0);
  };

  it("has the published members and no others", () => {
    const members: Record<keyof FakeHost, true> = {
      baseTree: true,
      addIssue: true,
      addPr: true,
      commit: true,
      script: true,
      issue: true,
      pr: true,
      prForBranch: true,
      issueStore: true,
      prStore: true,
      pushes: true,
      takeDispatches: true,
      appSlug: true,
      agentCalls: true,
      prs: true,
      git: true,
    };
    const prs: Record<keyof FakeHost["prs"], true> = { view: true };
    const git: Record<keyof FakeHost["git"], true> = { revision: true };
    const call: Record<keyof FakeHost["agentCalls"][number], true> = { role: true, prompt: true };
    const host = new FakeHost();
    for (const name of Object.keys(members)) assert.ok(name in host, name);
    assert.deepEqual([prs, git, call].map((part) => Object.keys(part)), [["view"], ["revision"], ["role", "prompt"]]);
  });

  it("rejects internal members", () => {
    const host = new FakeHost();
    typeChecked(
      // @ts-expect-error A `fail*` switch is internal.
      () => host.failPrReads,
      // @ts-expect-error Relationships are internal.
      () => host.parentStore,
      // @ts-expect-error Approvals are internal.
      () => host.approve,
      // @ts-expect-error Every host operation except `prs.view` and `git.revision` is internal.
      () => host.prs.comments,
      // @ts-expect-error A pull request shows only the fields that an Adopter reads.
      () => host.pr(1).commentRecords,
      // @ts-expect-error An issue shows only the fields that an Adopter reads.
      () => host.issue(1).labelEvents,
      // @ts-expect-error A script handler's request has only the role and the prompt.
      () => { host.script("reviewer", (request) => String(request.name)); },
      // @ts-expect-error A script handler gets the published host.
      () => { host.script("reviewer", (_request, fake) => String(fake.failPrReads)); },
    );
  });

  it("rejects the options that only the base's own tests use", () => {
    const host = new FakeHost();
    typeChecked(
      // @ts-expect-error `beforePublish` is internal.
      () => runReview(host, config, 1, { beforePublish: () => undefined }),
      // @ts-expect-error The run summary is internal.
      () => runImplement(host, config, implementStart, { runSummary: "" }),
    );
  });
});
