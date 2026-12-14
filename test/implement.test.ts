import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { STOP_SIGNALS } from "../implement/outcome.ts";
import { branchFor } from "../shared/branch.ts";
import { LABELS } from "../shared/labels.ts";
import { promptPath } from "../shared/prompt.ts";
import { stageOf } from "../shared/lifecycle.ts";
import { FakeHost, type Files } from "./fake-host.ts";
import { fixtureConfig as config } from "./fixture-config.ts";
import { runImplement } from "./harness.ts";

const SPEC = `## Problem statement
x

## Files
- pkg/widget/main.txt

## Acceptance criteria
- [ ] It works.
- [ ] \`make check\` passes.
`;

const COMPLETE = "<promise>COMPLETE</promise>";

/** A scripted implementer that commits `files` to the issue's branch and prints `stdout`. */
function builds(files: Files, stdout = COMPLETE) {
  return (_request: unknown, host: FakeHost) => {
    const issue = [...host.issueStore.values()].find((candidate) => candidate.labels.includes(LABELS.inProgress));
    if (issue === undefined) {
      throw new Error("no issue is in progress");
    }
    host.commit(branchFor(issue.number), "feat: build it", files);
    return stdout;
  };
}

function queued(host: FakeHost, title = "Make the widget fast", labels: string[] = [], issueType?: string): number {
  return host.addIssue({ title, body: SPEC, labels: [LABELS.implement, ...labels], issueType });
}

const start = { eventName: "issues", eventLabel: LABELS.implement } as const;
const dispatched = { eventName: "workflow_dispatch" } as const;

describe("the implement flow", () => {
  it("opens a pull request titled with the commit type and the one scope", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.script("implementer", builds({ "pkg/widget/main.txt": "v2", "tests/widget/main.test": "ok" }));
    await runImplement(host, config, start);
    const pr = host.prForBranch(branchFor(number));
    assert.equal(pr?.title, "feat(widget): make the widget fast");
    assert.match(pr?.body ?? "", new RegExp(`Closes #${number}\\.`));
    assert.equal(pr?.base, "main");
    assert.equal(stageOf(host.issue(number).labels), "PrOpen");
  });

  it("takes the commit type from the issue's Issue type", async () => {
    const host = new FakeHost();
    const number = queued(host, "Fix the widget", [], "Bug");
    host.script("implementer", builds({ "pkg/widget/main.txt": "v2" }));
    await runImplement(host, config, start);
    assert.equal(host.prForBranch(branchFor(number))?.title, "fix(widget): fix the widget");
  });

  it("ignores a bug label, because only the Issue type sets the commit type (R-FACTORY-004)", async () => {
    const host = new FakeHost();
    const number = queued(host, "Fix the widget", ["bug"]);
    host.script("implementer", builds({ "pkg/widget/main.txt": "v2" }));
    await runImplement(host, config, start);
    assert.equal(host.prForBranch(branchFor(number))?.title, "feat(widget): fix the widget");
  });

  it("runs the implementer at high effort and denies never-edit paths", async () => {
    const host = new FakeHost();
    queued(host);
    host.script("implementer", builds({ "pkg/widget/main.txt": "v2" }));
    await runImplement(host, config, start);
    const call = host.agentCalls[0];
    assert.equal(call?.setting.effort, "high");
    assert.ok(call?.permissions.deny.includes("Edit(pkg/*/VERSION)"));
    assert.ok(call?.permissions.deny.includes("Write(.github/workflows/**)"));
  });

  it("passes the issue as an input file and grants the Role contract's Skills (R-FACTORY-006)", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.script("implementer", builds({ "pkg/widget/main.txt": "v2" }));
    await runImplement(host, config, start);
    const call = host.agentCalls[0];
    assert.equal(call?.workspace?.dir, "/run/implement");
    assert.deepEqual(call?.workspace?.skills, ["mattpocock-skills:tdd", "mattpocock-skills:codebase-design", "software-factory:writing-standard"]);
    assert.match(call?.workspace?.inputs["issue.md"] ?? "", new RegExp(`Number: ${number}\nTitle: Make the widget fast`));
    assert.doesNotMatch(call?.prompt ?? "", /Make the widget fast/);
    assert.match(call?.prompt ?? "", /`\/run\/implement\/input\/issue\.md`/);
    assert.doesNotMatch(call?.prompt ?? "", /^---$/m);
  });

  for (const path of [".github/workflows/ci.yml", "pkg/widget/VERSION"]) {
    it(`refuses the push when the run changes ${path}, and blocks the issue`, async () => {
      const host = new FakeHost();
      const number = queued(host);
      host.script("implementer", builds({ "pkg/widget/main.txt": "v2", [path]: "x" }));
      await runImplement(host, config, start);
      assert.deepEqual(host.pushes, []);
      assert.equal(host.prStore.size, 0);
      assert.equal(stageOf(host.issue(number).labels), "Blocked");
      assert.match(host.issue(number).comments.at(-1) ?? "", new RegExp(path.replaceAll(".", "\\.")));
    });
  }

  it("opens a pull request for a human-review change and says so", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.script("implementer", builds({ "config/settings.txt": "x" }));
    await runImplement(host, config, start);
    const pr = host.prForBranch(branchFor(number));
    assert.equal(pr?.title, "feat(tooling): make the widget fast");
    assert.match(pr?.body ?? "", /human review/);
  });

  it("refuses a change that spans two scopes", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.script("implementer", builds({ "pkg/widget/main.txt": "v2", "pkg/gadget/main.txt": "v2" }));
    await runImplement(host, config, start);
    assert.equal(host.prStore.size, 0);
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.match(host.issue(number).comments.at(-1) ?? "", /several scopes/);
  });

  it("retries a failed run once, then blocks the issue", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.script("implementer", () => "I gave up.", () => "I gave up again.");

    await runImplement(host, config, start);
    assert.equal(stageOf(host.issue(number).labels), "Recovering");
    assert.deepEqual(host.takeDispatches(), [{ workflow: "factory-implement.yml", inputs: {} }]);

    await runImplement(host, config, dispatched);
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.deepEqual(host.takeDispatches(), []);
    assert.equal(host.prStore.size, 0);
  });

  it("counts a usage limit as a failed run", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.script("implementer", () => "Claude AI usage limit reached|1700000000");
    await runImplement(host, config, start);
    assert.equal(stageOf(host.issue(number).labels), "Recovering");
    assert.ok(!host.issue(number).labels.includes(LABELS.waiting));
  });

  it("counts a crashed agent job as a failed run", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.script("implementer", () => {
      throw new Error("the runner died");
    });
    await runImplement(host, config, start);
    assert.equal(stageOf(host.issue(number).labels), "Recovering");
  });

  it("blocks the issue when the agent stops on purpose", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.script("implementer", () => "<promise>SPEC_BREAKING</promise><reason>It renames the component.</reason>");
    await runImplement(host, config, start);
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.match(host.issue(number).comments.at(-1) ?? "", /renames the component/);
  });

  it("blocks the issue when the agent stops on a spec gap, even if it also signals completion", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.script("implementer", () => `${COMPLETE}<promise>SPEC_GAP</promise><reason>Criterion 2 needs an exit code the spec doesn't name.</reason>`);
    await runImplement(host, config, start);
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.match(host.issue(number).comments.at(-1) ?? "", /SPEC_GAP.*exit code the spec doesn't name/);
  });

  it("names every stop signal in the implementer prompt", () => {
    const prompt = readFileSync(promptPath("implementer"), "utf8");
    for (const signal of Object.keys(STOP_SIGNALS)) assert.ok(prompt.includes(`<promise>${signal}</promise>`), signal);
  });

  it("refuses an issue that has no spec", async () => {
    const host = new FakeHost();
    const number = host.addIssue({ title: "Do a thing", body: "just a note", labels: [LABELS.implement] });
    await runImplement(host, config, start);
    assert.deepEqual(host.agentCalls, []);
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.match(host.issue(number).comments.at(-1) ?? "", /no-spec/);
  });

  it("refuses an issue whose Issue type maps to no commit type when there is no default", async () => {
    const host = new FakeHost();
    const number = queued(host, "Tidy the widget", [], "Task");
    await runImplement(host, { ...config, defaultCommitType: undefined }, start);
    assert.deepEqual(host.agentCalls, []);
    const comment = host.issue(number).comments.at(-1) ?? "";
    assert.match(comment, /not-implementable/);
    assert.match(comment, /Issue types: Bug, Docs/);
  });

  it("refuses to overwrite someone else's commits on the agent branch", async () => {
    const host = new FakeHost();
    const number = queued(host);
    host.commit(branchFor(number), "wip", { "pkg/widget/main.txt": "mine" }, "someone@example.invalid");
    await runImplement(host, config, start);
    assert.deepEqual(host.agentCalls, []);
    assert.match(host.issue(number).comments.at(-1) ?? "", /foreign-commits/);
  });

  it("builds one issue per run, in priority order, and dispatches the next run", async () => {
    const host = new FakeHost();
    const older = queued(host, "Older");
    const urgent = queued(host, "Urgent", ["urgent"]);
    host.script("implementer", builds({ "pkg/widget/main.txt": "v2" }));
    await runImplement(host, config, start);
    assert.equal(stageOf(host.issue(urgent).labels), "PrOpen");
    assert.equal(stageOf(host.issue(older).labels), "Queued");
    assert.deepEqual(host.takeDispatches(), [{ workflow: "factory-implement.yml", inputs: {} }]);
  });
});
