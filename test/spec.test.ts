import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { splitNote } from "../spec/apply-comment.ts";
import { isScopeLabel, LABELS, scopeLabel } from "../shared/labels.ts";
import { specMessage } from "../shared/messages.ts";
import { applyEvent } from "../shared/issue.ts";
import { plan, stageOf } from "../shared/lifecycle.ts";
import { STORY_MARKER } from "../shared/relationships.ts";
import { stripScopeSuffixes } from "../shared/scope-suffix.ts";
import { specAgent, specApply, specBlocked, specFetch, type ScopedSpec, type SpecResult } from "../spec/jobs.ts";
import type { Story } from "../spec/steps.ts";
import { FakeHost } from "./fake-host.ts";
import { fixtureConfig as config } from "./fixture-config.ts";
import { runSpec } from "./harness.ts";

const GOOD = `## Problem statement
The widget is slow.

## Solution
Make it fast.

## User stories
1. As a user, I want a fast widget, so that I wait less.

## Implementation decisions
- Cache the result.

## Testing decisions
- Test the public call.

## Files
- pkg/widget/main.txt
- tests/widget/main.test

## Acceptance criteria
- [ ] The widget answers in under a second.
- [ ] \`make check\` passes.
- [ ] The \`ci\` workflow passes for \`widget\`.

## Out of scope
- Nothing else.
`;

const reply = (spec: string) => () => `<specs>\n<spec>\n${spec}\n</spec>\n</specs>`;

const BUG = `## Problem statement
The widget crashes on empty input.

## Solution
Return an empty result instead.

## Testing decisions
- Call the widget with empty input.

## Files
- pkg/widget/main.txt
- tests/widget/main.test

## Acceptance criteria
- [ ] A test calls the widget with empty input and fails before the fix.
- [ ] \`make check\` passes.
- [ ] The \`ci\` workflow passes for \`widget\`.
`;

function setup(labels: string[] = [], issueType?: string): { host: FakeHost; number: number } {
  const host = new FakeHost();
  host.baseTree = { "pkg/widget/main.txt": "v1" };
  const number = host.addIssue({ title: "Make the widget fast", body: "it is slow", labels: [LABELS.spec, ...labels], issueType });
  return { host, number };
}

/** Two more Specs in other scopes, for a run that splits. */
const GADGET = GOOD.replaceAll("widget", "gadget");
const GIZMO = GOOD.replaceAll("widget", "gizmo");

/** Returns specifier output with one `<spec>` tag per block: its attributes, then its text. */
const specs =
  (...blocks: [string, string][]) =>
  () =>
    `<specs>\n${blocks.map(([attributes, text]) => `<spec${attributes}>\n${text}\n</spec>`).join("\n")}\n</specs>`;

describe("the spec flow", () => {
  it("writes the spec above the original note and moves the issue to Specced", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const issue = host.issue(number);
    assert.equal(stageOf(issue.labels), "Specced");
    assert.match(issue.body, /^## Problem statement/);
    assert.match(issue.body, /## Original note\n\n<details>\n<summary>[^<]+<\/summary>\n\nit is slow\n\n<\/details>$/);
  });

  it("keeps the original note, once, when a person asks for the spec again", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD), reply(GOOD.replace("Make it fast.", "Make it faster.")));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    host.issue(number).labels = [LABELS.spec];
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const body = host.issue(number).body;
    assert.match(body, /Make it faster\./);
    assert.doesNotMatch(body, /Make it fast\./);
    assert.equal(body.match(/it is slow/g)?.length, 1);
    assert.match(body, /<details>\n<summary>[^<]+<\/summary>\n\nit is slow\n\n<\/details>$/);
  });

  it("gives a Bug the bug Spec template, with no user stories", async () => {
    const { host, number } = setup([], "Bug");
    host.script("specifier", reply(BUG));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Specced");
    const template = host.agentCalls[0]?.workspace?.inputs["template.md"] ?? "";
    assert.doesNotMatch(template, /User stories/);
    assert.match(template, /### Testing decisions/);
  });

  it("accepts a spec that includes an optional section or leaves it out", async () => {
    for (const spec of [BUG, `${BUG}\n## Out of scope\n- Other widgets.\n`]) {
      const { host, number } = setup([], "Bug");
      host.script("specifier", reply(spec));
      await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
      assert.equal(stageOf(host.issue(number).labels), "Specced");
    }
  });

  it("keeps a note that is itself a details block as written", async () => {
    const host = new FakeHost();
    host.baseTree = { "pkg/widget/main.txt": "v1" };
    const note = "<details>\n<summary>Logs</summary>\n\nboom\n</details>";
    const number = host.addIssue({ title: "Crash", body: note, labels: [LABELS.spec] });
    host.script("specifier", reply(GOOD), reply(GOOD));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    host.issue(number).labels = [LABELS.spec];
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(host.issue(number).body.split(note).length, 2);
  });

  it("ignores a bug label, because only the Issue type picks the template (R-FACTORY-004)", async () => {
    const { host, number } = setup(["bug"]);
    host.script("specifier", reply(BUG));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.match(host.agentCalls[0]?.workspace?.inputs["template.md"] ?? "", /### User stories/);
  });

  it("sets the Issue type that the first spec names on an issue that has none", async () => {
    const { host, number } = setup();
    host.script("specifier", specs([' type="Bug"', GOOD]));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Specced");
    assert.equal(host.issue(number).issueType, "Bug");
  });

  it("keeps the Issue type that a person set, whatever the spec names", async () => {
    const { host, number } = setup([], "Feature");
    host.script("specifier", specs([' type="Bug"', GOOD]));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Specced");
    assert.equal(host.issue(number).issueType, "Feature");
  });

  it("fails the spec check on a type that no commitTypes or templates key names, and sets no Issue type", async () => {
    const { host, number } = setup();
    host.script("specifier", specs([' type="Chore"', GOOD]));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    assert.match(host.issue(number).comments.at(-1) ?? "", /"Chore"/);
    assert.equal(host.issue(number).issueType, undefined);
  });

  it("fails the spec check on a type attribute on a later spec tag", async () => {
    const { host, number } = setup();
    host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
    host.script("specifier", specs(["", GOOD], [' type="Bug"', GADGET]));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    assert.match(host.issue(number).comments.at(-1) ?? "", /first/);
  });

  it("opens a Story and an extra Spec issue with the Issue type that the run set", async () => {
    const { host, number } = setup();
    host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
    const parent = GOOD.replace(/## Acceptance criteria\n(?:- .*\n)+\n/, "");
    const storyBody = (title: string) => `<story title="${title}">\n## User story\nAs a user, I want ${title}, so that I wait less.\n\n## Acceptance criteria\n- [ ] It works.\n- [ ] \`make check\` passes.\n- [ ] The \`ci\` workflow passes for \`widget\`.\n</story>`;
    host.script("specifier", specs([' type="Docs"', `${parent}\n${storyBody("One")}\n${storyBody("Two")}`], ["", GADGET]));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Specced");
    const children = [...host.parentStore.entries()].filter(([, owner]) => owner === number).map(([child]) => child);
    assert.equal(children.length, 2);
    const extra = number + 1;
    assert.match(host.issue(extra).title, /\(gadget\)$/);
    for (const created of [...children, extra]) {
      assert.equal(host.issue(created).issueType, "Docs");
    }
  });

  it("gives an issue with no template rule the full Spec template", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(BUG));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.match(host.agentCalls[0]?.workspace?.inputs["template.md"] ?? "", /### User stories/);
    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    assert.match(host.issue(number).comments.at(-1) ?? "", /## User stories/);
  });

  it("ignores a label that doesn't start the flow", async () => {
    const { host, number } = setup();
    await runSpec(host, config, { eventName: "issues", eventLabel: "bug", issue: number });
    assert.deepEqual(host.agentCalls, []);
    assert.equal(host.issue(number).body, "it is slow");
  });

  it("runs the specifier at high effort, read-only", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const call = host.agentCalls[0];
    assert.equal(call?.setting.effort, "high");
    assert.ok(call.permissions.deny.includes("Edit"));
  });

  it("passes the issue, the related issues, and the template as input files, and grants the Role contract's Skills (R-FACTORY-006)", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const call = host.agentCalls[0];
    assert.deepEqual(call?.workspace?.skills, ["software-factory:write-spec", "software-factory:writing-standard"]);
    assert.deepEqual(Object.keys(call.workspace.inputs).sort(), ["issue.md", "related-issues.md", "template.md"]);
    assert.match(call.workspace.inputs["issue.md"] ?? "", /it is slow/);
    assert.doesNotMatch(call.prompt, /it is slow/);
    assert.match(call.prompt, /`\/run\/spec\/input\/template\.md`/);
  });

  it("keeps a person's comment in the specifier's issue.md", async () => {
    const { host, number } = setup();
    host.addPersonComment(number, "A stranger's comment");
    host.script("specifier", reply(GOOD));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.match(host.agentCalls[0]?.workspace?.inputs["issue.md"] ?? "", /A stranger's comment/);
  });

  it("rejects a spec with no `## Files` section, retries once, then blocks the issue", async () => {
    const { host, number } = setup();
    const noFiles = GOOD.replace(/## Files\n[\s\S]*?\n\n/, "");
    host.script("specifier", reply(noFiles), reply(noFiles));

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    assert.equal(host.issue(number).body, "it is slow");
    assert.match(host.issue(number).comments.at(-1) ?? "", /## Files/);
    assert.deepEqual(host.takeDispatches(), [{ workflow: "factory-spec.yml", inputs: { issue: String(number) } }]);

    await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.deepEqual(host.takeDispatches(), []);
  });

  it("rejects a spec that doesn't end with the fixed criteria", async () => {
    const { host, number } = setup();
    const wrongOrder = GOOD.replace(
      "- [ ] The widget answers in under a second.\n- [ ] `make check` passes.",
      "- [ ] `make check` passes.\n- [ ] The widget answers in under a second.",
    );
    host.script("specifier", reply(wrongOrder));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    assert.match(host.issue(number).comments.at(-1) ?? "", /make check/);
  });

  it("rejects a spec whose files span two scopes", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD.replace("- tests/widget/main.test", "- tests/widget/main.test\n- pkg/gadget/main.txt")));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    assert.match(host.issue(number).comments.at(-1) ?? "", /several scopes/);
  });

  it("accepts a spec whose Depends on lists a path in another scope", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD.replace("## Acceptance criteria", "## Depends on\n- pkg/gadget/main.txt\n\n## Acceptance criteria")));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Specced");
  });

  it("requires the repository's extra sections and rules", async () => {
    const { host, number } = setup();
    const newComponent = GOOD.replaceAll("widget", "gadget").replace("- tests/gadget/main.test\n", "");
    host.script("specifier", reply(newComponent));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const comment = host.issue(number).comments.at(-1) ?? "";
    assert.match(comment, /## Test kind/);
    assert.match(comment, /tests\/gadget\//);
  });

  it("counts a crashed specifier as a failed run", async () => {
    const { host, number } = setup();
    host.script("specifier", () => {
      throw new Error("the runner died");
    });
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    assert.match(host.issue(number).comments.at(-1) ?? "", /the runner died/);
  });

  it("labels the issue with the scope of its spec", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const labels = host.issue(number).labels;
    assert.ok(labels.includes(scopeLabel("widget")));
    assert.equal(stageOf(labels), "Specced");
  });

  it("labels the original issue and each new issue with its own scope when a change splits", async () => {
    const { host, number } = setup();
    host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
    host.script("specifier", () => `<specs>\n<spec>\n${GOOD}\n</spec>\n<spec>\n${GOOD.replaceAll("widget", "gadget")}\n</spec>\n</specs>`);
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.ok(host.issue(number).labels.includes(scopeLabel("widget")));
    assert.ok(!host.issue(number).labels.includes(scopeLabel("gadget")));
    const other = host.issue(number + 1);
    assert.ok(other.labels.includes(scopeLabel("gadget")));
    assert.ok(other.labels.includes(LABELS.candidate));
  });

  it("gives each new issue the Issue type of the issue it splits from", async () => {
    const { host, number } = setup([], "Feature");
    host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
    host.script("specifier", () => `<specs>\n<spec>\n${GOOD}\n</spec>\n<spec>\n${GOOD.replaceAll("widget", "gadget")}\n</spec>\n</specs>`);
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(host.issue(number + 1).issueType, "Feature");
  });

  it("replaces the old scope label when a new spec changes the scope", async () => {
    const { host, number } = setup();
    host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
    host.script("specifier", reply(GOOD), reply(GOOD.replaceAll("widget", "gadget")));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const asked = plan(host.issue(number).labels, "human-requests-spec");
    assert.ok(asked);
    await host.issues.editLabels(number, asked.edit);
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const scopes = host.issue(number).labels.filter((label) => isScopeLabel(label));
    assert.deepEqual(scopes, [scopeLabel("gadget")]);
  });

  it("leaves the scope labels as they were when the spec run fails or retries", async () => {
    const { host, number } = setup([scopeLabel("gadget")]);
    const noFiles = GOOD.replace(/## Files\n[\s\S]*?\n\n/, "");
    host.script("specifier", reply(noFiles), reply(noFiles));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    assert.deepEqual(host.issue(number).labels.filter((label) => isScopeLabel(label)), [scopeLabel("gadget")]);
    await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.deepEqual(host.issue(number).labels.filter((label) => isScopeLabel(label)), [scopeLabel("gadget")]);
  });

  it("leaves the same labels when the apply step runs twice on one result", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD));
    const fetched = await specFetch(host, { issueNumber: number });
    assert.ok(fetched.go);
    const result = await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
    await specApply(host, { issue: fetched.issue, result });
    const once = [...host.issue(number).labels].sort();
    await specApply(host, { issue: fetched.issue, result });
    assert.deepEqual([...host.issue(number).labels].sort(), once);
    assert.ok(once.includes(scopeLabel("widget")));
  });

  it("opens each split issue once when the apply step runs twice on a split result", async () => {
    const { host, number } = setup();
    host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
    host.script("specifier", () => `<specs>\n<spec>\n${GOOD}\n</spec>\n<spec>\n${GOOD.replaceAll("widget", "gadget")}\n</spec>\n</specs>`);
    const fetched = await specFetch(host, { issueNumber: number });
    assert.ok(fetched.go);
    const result = await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
    await specApply(host, { issue: fetched.issue, result });
    await specApply(host, { issue: fetched.issue, result });
    assert.equal((await host.issues.list(LABELS.candidate)).filter((issue) => issue.labels.includes(scopeLabel("gadget"))).length, 1);
  });

  it("returns the runner's error message as the only problem when the specifier crashes", async () => {
    const { host, number } = setup();
    host.script("specifier", () => {
      throw new Error("the runner died");
    });
    const fetched = await specFetch(host, { issueNumber: number });
    assert.ok(fetched.go);
    assert.deepEqual(await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" }), { ok: false, problems: ["the runner died"] });
  });

  it("returns one problem when the specifier writes no spec", async () => {
    const { host, number } = setup();
    host.script("specifier", () => "<specs></specs>");
    const fetched = await specFetch(host, { issueNumber: number });
    assert.ok(fetched.go);
    assert.deepEqual(await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" }), {
      ok: false,
      problems: ["the output has no <spec> block inside <specs>"],
    });
  });

  describe("a Spec that quotes the <spec> tag", () => {
    async function agentResult(output: () => string) {
      const { host, number } = setup();
      host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
      host.script("specifier", output);
      const fetched = await specFetch(host, { issueNumber: number });
      assert.ok(fetched.go);
      return specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
    }

    const QUOTING = GOOD.replace(
      "The widget is slow.",
      "The widget is slow. Each `<story>` nests in its `<spec>`, closed by `</spec>`.\n\n```xml\n<spec blocked-by=\"1\">\n<story title=\"A\"></story>\n</spec>\n```",
    );

    it("keeps a tag inside a code span or a code block as text", async () => {
      const result = await agentResult(reply(QUOTING));
      assert.deepEqual(result.problems, []);
      assert.equal(result.specs?.length, 1);
      assert.match(result.specs[0]?.text ?? "", /closed by `<\/spec>`\./);
      assert.match(result.specs[0]?.text ?? "", /```xml\n<spec blocked-by="1">/);
    });

    it("still reports a <spec> tag outside code", async () => {
      const result = await agentResult(reply(GOOD.replace("The widget is slow.", "The widget is slow. <spec>")));
      assert.deepEqual(result.problems, ["the spec still contains a <spec> tag"]);
    });

    it("still ends a block at a closing tag outside code", async () => {
      const result = await agentResult(() => `<specs>\n<spec>\n${QUOTING}\n</spec>\n<spec>\n${GADGET}\n</spec>\n</specs>`);
      assert.deepEqual(result.problems, []);
      assert.equal(result.specs?.length, 2);
      assert.match(result.specs[1]?.text ?? "", /^## Problem statement\nThe gadget is slow\./);
    });
  });

  describe("blocked-by on <spec>", () => {
    async function agentResult(output: () => string) {
      const { host, number } = setup();
      host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1", "pkg/gizmo/main.txt": "v1" };
      host.script("specifier", output);
      const fetched = await specFetch(host, { issueNumber: number });
      assert.ok(fetched.go);
      return specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
    }

    it("carries the sibling Specs and the existing issues that each Spec waits for", async () => {
      const result = await agentResult(specs(["", GOOD], [' blocked-by="#42"', GADGET], [' blocked-by="1 2 #7"', GIZMO]));
      assert.deepEqual(result.problems, []);
      assert.deepEqual(
        result.specs?.map((spec) => spec.blockedBy),
        [
          { specIndexes: [], issues: [] },
          { specIndexes: [], issues: [42] },
          { specIndexes: [0, 1], issues: [7] },
        ],
      );
    });

    it("rejects a position out of range and names the spec", async () => {
      const result = await agentResult(specs(["", GOOD], [' blocked-by="3"', GADGET]));
      assert.equal(result.ok, false);
      assert.deepEqual(result.problems, ["spec 2 names spec 3 in blocked-by, but the output has only 2 specs"]);
    });

    it("rejects a spec that waits for itself and names the spec", async () => {
      const result = await agentResult(specs(["", GOOD], [' blocked-by="2"', GADGET]));
      assert.equal(result.ok, false);
      assert.deepEqual(result.problems, ["spec 2 names itself in blocked-by; a spec can't wait for itself"]);
    });

    it("rejects a cycle among the extra specs and names each spec in it", async () => {
      const result = await agentResult(specs(["", GOOD], [' blocked-by="3"', GADGET], [' blocked-by="2"', GIZMO]));
      assert.equal(result.ok, false);
      assert.deepEqual(result.problems, ["specs 2, 3 wait for each other in blocked-by (spec 2 → spec 3 → spec 2); remove one of those links"]);
    });

    it("rejects a first spec that waits for an extra spec, because each extra spec already waits for it", async () => {
      const result = await agentResult(specs([' blocked-by="2"', GOOD], ["", GADGET]));
      assert.equal(result.ok, false);
      assert.deepEqual(result.problems, ["spec 1 names spec 2 in blocked-by, which makes a cycle: each extra spec already waits for spec 1"]);
    });

    for (const [attributes, why] of [
      [' blocked-by="two"', "a token that is neither a position nor an issue"],
      [' blocked-by="#0"', "issue number zero"],
      [" blocked-by=2", "an unquoted value"],
      [' depends-on="1"', "an unknown attribute"],
    ] as const) {
      it(`rejects a malformed attribute with ${why} and names the spec`, async () => {
        const result = await agentResult(specs(["", GOOD], [attributes, GADGET]));
        assert.equal(result.ok, false);
        assert.equal(result.problems.length, 1);
        assert.match(result.problems[0] ?? "", /^spec 2 has a malformed/);
      });
    }

    it("retries a bad sibling reference once, then blocks the issue", async () => {
      const { host, number } = setup();
      host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
      const bad = specs(["", GOOD], [' blocked-by="2"', GADGET]);
      host.script("specifier", bad, bad);

      await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
      assert.equal(stageOf(host.issue(number).labels), "Respeccing");
      assert.match(host.issue(number).comments.at(-1) ?? "", /spec 2 names itself in blocked-by/);

      await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
      assert.equal(stageOf(host.issue(number).labels), "Blocked");
    });
  });

  it("skips an issue that isn't waiting for a spec", async () => {
    const { host, number } = setup();
    host.issue(number).labels = [LABELS.candidate];
    await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
    assert.deepEqual(host.agentCalls, []);
  });
});

describe("the specifier's Related issues", () => {
  /** Returns the related issues that the specifier reads as an input file. */
  const relatedSection = (host: FakeHost): string => {
    const text = host.agentCalls[0]?.workspace?.inputs["related-issues.md"];
    assert.ok(text !== undefined, "the run has no related-issues.md input");
    return text;
  };

  it("shows the issue's links and the other open issues, with titles but no bodies", async () => {
    const { host, number } = setup();
    const open = host.addIssue({ title: "Open blocker", body: "secret body", labels: [LABELS.candidate], issueType: "Feature" });
    const cleared = host.addIssue({ title: "Cleared blocker", body: "b", state: "closed", closeReason: "completed" });
    const broken = host.addIssue({ title: "Dropped blocker", body: "b", state: "closed", closeReason: "not_planned" });
    const dependent = host.addIssue({ title: "Waits for this", body: "b", labels: [LABELS.implement] });
    const parent = host.addIssue({ title: "The parent", body: "b" });
    const child = host.addIssue({ title: "A sub-issue", body: "b" });
    for (const blocker of [open, cleared, broken]) await host.issues.addBlockedBy(number, blocker);
    host.addUnreadableBlocker(number);
    await host.issues.addBlockedBy(dependent, number);
    await host.issues.addSubIssue(parent, number);
    await host.issues.addSubIssue(number, child);
    host.script("specifier", reply(GOOD));

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    const section = relatedSection(host);
    assert.match(section, /### This issue's links/);
    assert.match(section, new RegExp(`Blocker: #${open} "Open blocker": open`));
    assert.match(section, new RegExp(`Blocker: #${cleared} "Cleared blocker": cleared`));
    assert.match(section, new RegExp(`Blocker: #${broken} "Dropped blocker": Broken dependency`));
    assert.match(section, /Blocker the factory can't read: Broken dependency/);
    assert.match(section, new RegExp(`Blocks #${dependent} "Waits for this"`));
    assert.match(section, new RegExp(`Parent: #${parent} "The parent"`));
    assert.match(section, new RegExp(`Sub-issue: #${child} "A sub-issue"`));
    assert.match(section, /### Other open issues/);
    assert.match(section, new RegExp(`#${open} "Open blocker" \\(Issue type: Feature; stage: Specced\\)`));
    assert.match(section, new RegExp(`#${dependent} "Waits for this" \\(Issue type: none; stage: Queued\\)`));
    assert.doesNotMatch(section, new RegExp(`#${number} "Make the widget fast"`), "the list leaves out the issue itself");
    assert.doesNotMatch(section, /Cleared blocker" \(/, "the list leaves out closed issues");
    assert.doesNotMatch(section, /secret body/);
    assert.doesNotMatch(section, /more open issues/);
  });
  it("lists the 100 most recently updated other open issues and notes that the list is cut", async () => {
    const { host, number } = setup();
    for (let index = 1; index <= 101; index++) host.addIssue({ title: `Other ${index}`, body: "b" });
    host.script("specifier", reply(GOOD));

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    const section = relatedSection(host);
    assert.equal(section.match(/^- #\d+ "Other \d+"/gm)?.length, 100);
    assert.match(section, /"Other 101"/);
    assert.doesNotMatch(section, /"Other 1"/, "the least recently updated issue falls off the list");
    assert.match(section, /The repository has more open issues\. This list shows only the 100 most recently updated\./);
  });

  it("lists 100 other open issues without a note when no more exist", async () => {
    const { host, number } = setup();
    for (let index = 1; index <= 100; index++) host.addIssue({ title: `Other ${index}`, body: "b" });
    host.script("specifier", reply(GOOD));

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    const section = relatedSection(host);
    assert.equal(section.match(/^- #\d+ "Other \d+"/gm)?.length, 100);
    assert.doesNotMatch(section, /more open issues/);
  });

  it("fails the run with no label change when a read fails", async () => {
    for (const fail of [(host: FakeHost) => (host.failRelationshipReads = true), (host: FakeHost) => (host.failRecentIssueReads = true)]) {
      const { host, number } = setup();
      host.script("specifier", reply(GOOD));
      fail(host);
      const before = [...host.issue(number).labels];

      await assert.rejects(runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number }));

      assert.deepEqual(host.issue(number).labels, before);
      assert.deepEqual(host.agentCalls, []);
      assert.deepEqual(host.issue(number).comments, []);
    }
  });
});

describe("the links that specApply writes (R-FACTORY-005)", () => {
  function splitSetup(): { host: FakeHost; number: number } {
    const { host, number } = setup();
    host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1", "pkg/gizmo/main.txt": "v1" };
    return { host, number };
  }

  /** The numbers of the open extra Specs split from `origin`, by scope. */
  function extraSpec(host: FakeHost, origin: number, scope: string): number {
    const found = [...host.issueStore.values()].find((issue) => issue.number !== origin && issue.state === "open" && issue.labels.includes(scopeLabel(scope)));
    assert.ok(found, `no extra spec for ${scope}`);
    return found.number;
  }

  it("blocks each extra Spec by the origin, as a star", async () => {
    const { host, number } = splitSetup();
    host.script("specifier", specs(["", GOOD], ["", GADGET], ["", GIZMO]));

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    assert.deepEqual(host.blockedByStore.get(extraSpec(host, number, "gadget")), [number]);
    assert.deepEqual(host.blockedByStore.get(extraSpec(host, number, "gizmo")), [number]);
    assert.equal(host.blockedByStore.get(number), undefined);
  });

  it("adds no duplicate link and no second comment when the apply step runs twice", async () => {
    const { host, number } = splitSetup();
    host.script("specifier", specs(["", GOOD], ["", GADGET]));
    const fetched = await specFetch(host, { issueNumber: number });
    assert.ok(fetched.go);
    const result = await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });

    await specApply(host, { issue: fetched.issue, result });
    await specApply(host, { issue: fetched.issue, result });

    assert.deepEqual(host.blockedByStore.get(extraSpec(host, number, "gadget")), [number]);
    assert.equal(host.issue(number).comments.length, 1);
    assert.doesNotMatch(host.issue(number).comments[0] ?? "", /not written|failed/);
  });

  it("links sibling Specs that blocked-by names by position, and writes a link to spec 1 once", async () => {
    const { host, number } = splitSetup();
    host.script("specifier", specs(["", GOOD], [' blocked-by="1"', GADGET], [' blocked-by="2 1"', GIZMO]));

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    const gadget = extraSpec(host, number, "gadget");
    assert.deepEqual(host.blockedByStore.get(gadget), [number]);
    assert.deepEqual(host.blockedByStore.get(extraSpec(host, number, "gizmo")), [number, gadget]);
  });

  it("links each declared #N Blocker that is open, and names each one it skips with the reason", async () => {
    const { host, number } = splitSetup();
    const open = host.addIssue({ title: "Open work", body: "" });
    const done = host.addIssue({ title: "Done work", body: "", state: "closed", closeReason: "completed" });
    const dropped = host.addIssue({ title: "Dropped work", body: "", state: "closed", closeReason: "not_planned" });
    const gadget = dropped + 1;
    host.script("specifier", specs([` blocked-by="#${open} #${done} #${dropped} #999 #${number}"`, GOOD], [` blocked-by="#${gadget} #${open}"`, GADGET]));

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    assert.equal(extraSpec(host, number, "gadget"), gadget);
    assert.deepEqual(host.blockedByStore.get(number), [open]);
    assert.deepEqual(host.blockedByStore.get(gadget), [number, open]);
    const comment = host.issue(number).comments.at(-1) ?? "";
    assert.match(comment, new RegExp(`#${number} waits for #${done}: skipped, because #${done} closed as completed, so it's already cleared`));
    assert.match(comment, new RegExp(`#${number} waits for #${dropped}: skipped, because #${dropped} is a Broken dependency: it closed as not planned`));
    assert.match(comment, new RegExp(`#${number} waits for #999: skipped, because #999 isn't an issue in this repository`));
    assert.match(comment, new RegExp(`#${number} waits for #${number}: skipped, because an issue can't wait for itself`));
    assert.match(comment, new RegExp(`#${gadget} waits for #${gadget}: skipped, because an issue can't wait for itself`));
    assert.doesNotMatch(comment, new RegExp(`waits for #${open}`));
  });

  it("keeps the Spec and the issues when a link fails to write, and names the link", async () => {
    const { host, number } = splitSetup();
    const open = host.addIssue({ title: "Open work", body: "" });
    host.script("specifier", specs([` blocked-by="#${open}"`, GOOD], ["", GADGET]));
    host.failLinkWrites = true;

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    const gadget = extraSpec(host, number, "gadget");
    assert.equal(stageOf(host.issue(number).labels), "Specced");
    assert.match(host.issue(number).body, /^## Problem statement/);
    assert.match(host.issue(gadget).body, /## Problem statement/);
    const comment = host.issue(number).comments.at(-1) ?? "";
    assert.match(comment, new RegExp(`#${number} waits for #${open}: failed to write: the link write failed`));
    assert.match(comment, new RegExp(`#${gadget} waits for #${number}: failed to write: the link write failed`));
  });

  it("names a declared Blocker it couldn't check as a failed link", async () => {
    const { host, number } = splitSetup();
    host.script("specifier", specs([' blocked-by="#999"', GOOD]));
    const fetched = await specFetch(host, { issueNumber: number });
    assert.ok(fetched.go);
    const result = await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
    host.failRelationshipReads = true;

    await specApply(host, { issue: fetched.issue, result });

    assert.equal(stageOf(host.issue(number).labels), "Specced");
    assert.match(host.issue(number).comments.at(-1) ?? "", new RegExp(`#${number} waits for #999: failed to write: relationship read failed`));
  });

  it("names the origin's Dependents on a split and adds no links for them", async () => {
    const { host, number } = splitSetup();
    const dependent = host.addIssue({ title: "Later work", body: "" });
    host.blockedByStore.set(dependent, [number]);
    host.script("specifier", specs(["", GOOD], ["", GADGET]));

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    const gadget = extraSpec(host, number, "gadget");
    assert.deepEqual(host.blockedByStore.get(dependent), [number]);
    const comment = host.issue(number).comments.at(-1) ?? "";
    assert.match(comment, new RegExp(`#${dependent} waits for this issue`));
    assert.doesNotMatch(comment, new RegExp(`#${gadget} waits for this issue|#${gadget}(, #\\d+)* wait for this issue`));
  });

  it("doesn't name the Dependents when the change doesn't split", async () => {
    const { host, number } = splitSetup();
    const dependent = host.addIssue({ title: "Later work", body: "" });
    host.blockedByStore.set(dependent, [number]);
    host.script("specifier", specs(["", GOOD]));

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    assert.doesNotMatch(host.issue(number).comments.at(-1) ?? "", /wait(s)? for this issue/);
  });

  it("keeps an extra Spec that a respec no longer produces open, and names it for a person to close", async () => {
    const { host, number } = splitSetup();
    host.script("specifier", specs(["", GOOD], ["", GADGET], ["", GIZMO]), specs(["", GOOD], ["", GADGET]));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const gadget = extraSpec(host, number, "gadget");
    const gizmo = extraSpec(host, number, "gizmo");
    host.issue(number).labels = [LABELS.spec];

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    assert.equal(host.issue(gizmo).state, "open");
    assert.equal(extraSpec(host, number, "gadget"), gadget);
    const comment = host.issue(number).comments.at(-1) ?? "";
    assert.match(comment, new RegExp(`This run no longer produces #${gizmo}`));
    assert.doesNotMatch(comment, new RegExp(`no longer produces[^.]*#${gadget}`));
    assert.doesNotMatch(comment, new RegExp(`#${gizmo} waits for this issue`));
  });

  it("names a stale extra Spec even when the respec doesn't split", async () => {
    const { host, number } = splitSetup();
    host.script("specifier", specs(["", GOOD], ["", GADGET]), specs(["", GOOD]));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const gadget = extraSpec(host, number, "gadget");
    host.issue(number).labels = [LABELS.spec];

    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });

    assert.match(host.issue(number).comments.at(-1) ?? "", new RegExp(`This run no longer produces #${gadget}`));
  });

  it("still names a stale extra Spec when it can't read the origin's Dependents", async () => {
    const { host, number } = splitSetup();
    host.script("specifier", specs(["", GOOD], ["", GADGET]), specs(["", GOOD]));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const gadget = extraSpec(host, number, "gadget");
    host.issue(number).labels = [LABELS.spec];
    const fetched = await specFetch(host, { issueNumber: number });
    assert.ok(fetched.go);
    const result = await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
    host.failRelationshipReads = true;

    await specApply(host, { issue: fetched.issue, result });

    const comment = host.issue(number).comments.at(-1) ?? "";
    assert.match(comment, new RegExp(`This run no longer produces #${gadget}`));
    assert.match(comment, /couldn't read the issues that wait for this issue: relationship read failed/);
  });
});

describe("Stories in the spec flow (R-FACTORY-005)", () => {
  const BASE = "abc1234abc1234";
  const WIDGET = "widget";

  /** A Story's sections, as the Story template defines them. */
  const storySections = (text: string) => `## User story\n${text}\n\n## Acceptance criteria\n- [ ] It works.\n- [ ] \`make check\` passes.\n- [ ] The \`ci\` workflow passes for \`widget\`.`;

  /** `blocked-by` gives sibling positions (1-based) and `#N` issues, as the specifier writes them. */
  function story(title: string, text = title, blockedBy: { siblings?: number[]; issues?: number[] } = {}): Story {
    return { title, text: storySections(text), blockedBy: { specIndexes: (blockedBy.siblings ?? []).map((position) => position - 1), issues: blockedBy.issues ?? [] } };
  }

  function resultOf(...specsWithStories: { scope?: string; stories: Story[] }[]): SpecResult {
    const list = specsWithStories.map((entry): ScopedSpec => ({ text: GOOD, scope: entry.scope ?? WIDGET, blockedBy: { specIndexes: [], issues: [] }, stories: entry.stories }));
    return { ok: true, problems: [], specs: list };
  }

  async function apply(host: FakeHost, number: number, result: SpecResult): Promise<void> {
    await specApply(host, { issue: await host.issues.view(number), result, specBase: BASE });
  }

  /** The numbers of the issues that are sub-issues of `parent`. */
  function storiesOfParent(host: FakeHost, parent: number): number[] {
    return [...host.parentStore.entries()].filter(([, owner]) => owner === parent).map(([child]) => child);
  }

  function storySetup(issueType?: string): { host: FakeHost; number: number } {
    const made = setup([], issueType);
    made.host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
    return made;
  }

  describe("specApply", () => {
    it("opens each Story as a Candidate sub-issue with the Parent's title prefix, scope label, and Issue type", async () => {
      const { host, number } = storySetup("Feature");
      await apply(host, number, resultOf({ stories: [story("Cache it", "Cache the result."), story("Index it")] }));

      const children = storiesOfParent(host, number);
      assert.equal(children.length, 2);
      const [first, second] = children.map((child) => host.issue(child));
      assert.equal(first?.title, "Make the widget fast: Cache it");
      assert.equal(second?.title, "Make the widget fast: Index it");
      for (const child of [first, second]) {
        assert.deepEqual(child.labels, [LABELS.candidate, scopeLabel(WIDGET)]);
        assert.equal(child.issueType, "Feature");
      }
      assert.equal(first.body, `<!-- spec-base: ${BASE} -->\n${STORY_MARKER}\n${storySections("Cache the result.")}`);
      assert.doesNotMatch(host.issue(number).body, /User story/);
    });

    it("makes a Story wait for the sibling Stories and the issues in its blocked-by, and a repeat run writes nothing new", async () => {
      const { host, number } = storySetup();
      const open = host.addIssue({ title: "Open work", body: "" });
      const result = resultOf({ stories: [story("One"), story("Two", "Two", { siblings: [1], issues: [open] }), story("Three", "Three", { siblings: [2, 1] })] });
      await apply(host, number, result);

      const [one, two, three] = storiesOfParent(host, number);
      assert.ok(one !== undefined && two !== undefined && three !== undefined);
      assert.deepEqual(host.blockedByStore.get(two), [one, open]);
      assert.deepEqual(host.blockedByStore.get(three), [two, one]);
      assert.equal(host.blockedByStore.get(one), undefined);

      const issues = host.issueStore.size;
      const links = JSON.stringify([...host.blockedByStore]);
      const parents = JSON.stringify([...host.parentStore]);
      const bodies = JSON.stringify([...host.issueStore.values()].map((issue) => [issue.body, issue.labels]));
      await apply(host, number, result);
      assert.equal(host.issueStore.size, issues);
      assert.equal(JSON.stringify([...host.blockedByStore]), links);
      assert.equal(JSON.stringify([...host.parentStore]), parents);
      assert.equal(JSON.stringify([...host.issueStore.values()].map((issue) => [issue.body, issue.labels])), bodies);
      assert.equal(host.issue(number).comments.length, 1);
    });

    describe("a respec", () => {
      async function respec(host: FakeHost, number: number, result: SpecResult): Promise<void> {
        host.issue(number).labels = [LABELS.spec];
        await apply(host, number, result);
      }

      it("rewrites a Story with the same title, opens a new one, and names a dropped one without closing or unlinking it", async () => {
        const { host, number } = storySetup();
        await apply(host, number, resultOf({ stories: [story("Keep", "Old text."), story("Drop")] }));
        const [keep, drop] = storiesOfParent(host, number);
        assert.ok(keep !== undefined && drop !== undefined);
        host.issue(keep).labels.push("urgent");

        await respec(host, number, resultOf({ stories: [story("Keep", "New text."), story("Add")] }));

        assert.deepEqual(storiesOfParent(host, number).slice(0, 2), [keep, drop]);
        assert.match(host.issue(keep).body, /New text\./);
        assert.doesNotMatch(host.issue(keep).body, /Old text\./);
        assert.deepEqual(host.issue(keep).labels, [LABELS.candidate, scopeLabel(WIDGET), "urgent"]);
        const added = storiesOfParent(host, number).filter((child) => ![keep, drop].includes(child));
        assert.deepEqual(added.map((child) => host.issue(child).title), ["Make the widget fast: Add"]);
        assert.equal(host.issue(drop).state, "open");
        assert.equal(host.parentStore.get(drop), number);
        const comment = host.issue(number).comments.at(-1) ?? "";
        assert.match(comment, new RegExp(`no longer produces the Story #${drop}`));
        assert.doesNotMatch(comment, new RegExp(`#${keep}\\b`));
      });
    });

    it("names a Story whose sub-issue link failed to write, and still finishes the job", async () => {
      const { host, number } = storySetup();
      host.issues.addSubIssue = async () => {
        throw new Error("the sub-issue write failed");
      };

      await apply(host, number, resultOf({ stories: [story("One"), story("Two", "Two", { siblings: [1] })] }));

      assert.equal(stageOf(host.issue(number).labels), "Specced");
      const created = [...host.issueStore.values()].filter((issue) => issue.title.startsWith("Make the widget fast: "));
      assert.equal(created.length, 2);
      const comment = host.issue(number).comments.at(-1) ?? "";
      for (const child of created) {
        assert.match(comment, new RegExp(`#${child.number}[^\\n]*sub-issue[^\\n]*the sub-issue write failed`));
      }
    });
  });

  describe("specFetch", () => {
    const STORY_BODY = `<!-- spec-base: ${BASE} -->\n${STORY_MARKER}\n${storySections("A story.")}`;

    /** A Parent at NeedsSpec with two Stories at `labels` and `state`. The first is always Specced. */
    async function parentWithStories(second: { readonly labels: readonly string[]; readonly state?: "open" | "closed" }): Promise<{ host: FakeHost; parent: number; moved: number }> {
      const { host, number } = storySetup();
      const specced = host.addIssue({ title: "Parent: One", body: STORY_BODY, labels: [LABELS.candidate, scopeLabel(WIDGET)] });
      const moved = host.addIssue({ title: "Parent: Two", body: STORY_BODY, labels: [...second.labels], ...(second.state === undefined ? {} : { state: second.state }) });
      await host.issues.addSubIssue(number, specced);
      await host.issues.addSubIssue(number, moved);
      return { host, parent: number, moved };
    }

    it("lets a Parent go to the specifier while every Story is Specced", async () => {
      const { host, parent } = await parentWithStories({ labels: [LABELS.candidate, scopeLabel(WIDGET)] });
      const fetched = await specFetch(host, { issueNumber: parent });
      assert.equal(fetched.go, true);
      assert.equal(stageOf(host.issue(parent).labels), "NeedsSpec");
    });

    for (const [why, second, stage] of [
      ["queued", { labels: [LABELS.candidate, LABELS.implement] }, "Queued"],
      ["in progress", { labels: [LABELS.candidate, LABELS.inProgress] }, "InProgress"],
      ["closed", { labels: [LABELS.candidate], state: "closed" as const }, "closed"],
    ] as const) {
      it(`moves a Parent to Blocked and names a Story that is ${why}, and a second run changes nothing (R-FACTORY-003)`, async () => {
        const { host, parent, moved } = await parentWithStories(second);

        const fetched = await specFetch(host, { issueNumber: parent });

        assert.equal(fetched.go, false);
        assert.equal(stageOf(host.issue(parent).labels), "Blocked");
        assert.equal(host.issue(parent).comments.length, 1);
        const comment = host.issue(parent).comments[0] ?? "";
        assert.match(comment, new RegExp(`#${moved}[^\\n]*${stage}`));
        assert.equal(comment.match(/#\d+/g)?.length, 1);

        const labels = [...host.issue(parent).labels];
        assert.equal((await specFetch(host, { issueNumber: parent })).go, false);
        assert.deepEqual(host.issue(parent).labels, labels);
        assert.equal(host.issue(parent).comments.length, 1);
      });
    }
  });
});

describe("a split into Stories through the whole flow (R-FACTORY-005)", () => {
  /** A Parent without the sections that the Story template defines. */
  const PARENT = GOOD.replace(/## Acceptance criteria\n(?:- .*\n)+\n/, "");
  const BUG_PARENT = BUG;

  const storyText = (what: string) => `## User story\nAs a user, I want ${what}, so that I wait less.\n\n## Acceptance criteria\n- [ ] It works.\n- [ ] \`make check\` passes.\n- [ ] The \`ci\` workflow passes for \`widget\`.`;
  const storyTag = (title: string, attributes = "") => `<story title="${title}"${attributes}>\n${storyText(title)}\n</story>`;

  /** Returns specifier output: one `<spec>` tag that holds `parent` and then `stories`. */
  const withStories = (parent: string, ...stories: string[]) => () => `<specs>\n<spec>\n${parent}\n${stories.join("\n")}\n</spec>\n</specs>`;

  const dispatch = (host: FakeHost, issue: number) => runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue });
  const subIssues = (host: FakeHost, parent: number) => [...host.parentStore.entries()].filter(([, owner]) => owner === parent).map(([child]) => child);

  it("opens two Story sub-issues for a reply with two Stories", async () => {
    const { host, number } = setup();
    host.script("specifier", withStories(PARENT, storyTag("Cache it"), storyTag("Index it", ' blocked-by="1"')));

    await dispatch(host, number);

    assert.equal(stageOf(host.issue(number).labels), "Specced");
    const children = subIssues(host, number);
    assert.deepEqual(children.map((child) => host.issue(child).title), ["Make the widget fast: Cache it", "Make the widget fast: Index it"]);
    assert.doesNotMatch(host.issue(number).body, /<story|## User story\n/);
    assert.deepEqual(host.blockedByStore.get(children[1] ?? 0), [children[0]]);
  });

  for (const [why, parent, issueType, stories, problem] of [
    ["one Story", PARENT, undefined, [storyTag("Only")], /a spec has no Story or at least two, but this one has 1/],
    ["Stories on the bug template", BUG_PARENT, "Bug", [storyTag("One"), storyTag("Two")], /only a spec on the full template may have Stories/],
  ] as const) {
    it(`sends the run back once for a reply with ${why}, and then blocks the issue`, async () => {
      const { host, number } = setup([], issueType);
      const bad = withStories(parent, ...stories);
      host.script("specifier", bad, bad);

      await dispatch(host, number);
      assert.equal(stageOf(host.issue(number).labels), "Respeccing");
      assert.match(host.issue(number).comments.at(-1) ?? "", problem);

      await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
      assert.equal(stageOf(host.issue(number).labels), "Blocked");
      assert.deepEqual(subIssues(host, number), []);
    });
  }
});

describe("the scope suffix in an issue's title", () => {
  const scoped = (scope: string): ScopedSpec => ({ text: GOOD, scope, blockedBy: { specIndexes: [], issues: [] }, stories: [] });
  const resultFor = (...scopes: string[]): SpecResult => ({ ok: true, problems: [], specs: scopes.map(scoped) });

  /** An issue with `title` that carries `labels`, and a host that knows no other issue. */
  function titled(title: string, labels: string[] = []): { host: FakeHost; number: number } {
    const host = new FakeHost();
    const number = host.addIssue({ title, body: "it is slow", labels: [LABELS.spec, ...labels] });
    return { host, number };
  }

  async function apply(host: FakeHost, number: number, result: SpecResult): Promise<void> {
    await specApply(host, { issue: await host.issues.view(number), result });
  }

  it("gives a split of a split one scope suffix, and a respec the issue's new scope", async () => {
    const split = titled("Make it fast (implement)", [scopeLabel("implement")]);
    await apply(split.host, split.number, resultFor("implement", "cli"));
    assert.equal(split.host.issue(split.number + 1).title, "Make it fast (cli)");

    const respec = titled("Make it fast (cli)", [scopeLabel("cli")]);
    await apply(respec.host, respec.number, resultFor("implement"));
    assert.equal(respec.host.issue(respec.number).title, "Make it fast (implement)");
  });

  it("strips two stacked scope suffixes from the source title of an extra Spec", async () => {
    const { host, number } = titled("Make it fast (widget) (gadget)", [scopeLabel("widget")]);
    await apply(host, number, resultFor("gadget", "gizmo"));
    assert.equal(host.issue(number).title, "Make it fast (widget) (gadget)");
    assert.equal(host.issue(number + 1).title, "Make it fast (gizmo)");
  });

  it("opens the Stories of a Parent under the title that the Parent holds after the change", async () => {
    const { host, number } = titled("Make it fast (cli)", [scopeLabel("cli")]);
    const result: SpecResult = {
      ok: true,
      problems: [],
      specs: [{ ...scoped("implement"), stories: [{ title: "Cache it", text: GOOD, blockedBy: { specIndexes: [], issues: [] } }] }],
    };
    await apply(host, number, result);
    assert.equal(host.issue(number).title, "Make it fast (implement)");
    const [story] = [...host.parentStore.entries()].filter(([, parent]) => parent === number).map(([child]) => child);
    assert.ok(story !== undefined);
    assert.match(host.issue(story).title, /^Make it fast \(implement\): Cache it$/);
  });

  it("leaves the title when a respec keeps the scope", async () => {
    const { host, number } = titled("Make it fast (cli)", [scopeLabel("cli")]);
    await apply(host, number, resultFor("cli"));
    assert.equal(host.issue(number).title, "Make it fast (cli)");
  });

  it("leaves a title with no scope suffix as it is on a respec and gives an extra Spec one suffix", async () => {
    const { host, number } = titled("Make it fast", [scopeLabel("cli")]);
    await apply(host, number, resultFor("implement", "gadget"));
    assert.equal(host.issue(number).title, "Make it fast");
    assert.equal(host.issue(number + 1).title, "Make it fast (gadget)");
  });

  it("keeps parentheses that name no known scope on both paths", async () => {
    const { host, number } = titled("Make it fast (see #12)", [scopeLabel("cli")]);
    await apply(host, number, resultFor("implement", "gadget"));
    assert.equal(host.issue(number).title, "Make it fast (see #12)");
    assert.equal(host.issue(number + 1).title, "Make it fast (see #12) (gadget)");
  });

  it("makes no further title change and opens no extra issue when the apply step repeats on one result", async () => {
    const { host, number } = titled("Make it fast (cli)", [scopeLabel("cli")]);
    const result = resultFor("implement", "gadget");
    await apply(host, number, result);
    const titles = () => [number, number + 1].map((n) => host.issue(n).title);
    const once = titles();
    assert.deepEqual(once, ["Make it fast (implement)", "Make it fast (gadget)"]);
    const edits: string[] = [];
    const original = { ...host.issues };
    host.issues.setTitle = async (n, title) => {
      edits.push(title);
      await original.setTitle(n, title);
    };
    await apply(host, number, result);
    assert.deepEqual(titles(), once);
    assert.deepEqual(edits, []);
    assert.equal((await host.issues.list(scopeLabel("gadget"))).length, 1);
  });

  it("keeps the title of a candidate that a retry reuses", async () => {
    const { host, number } = titled("Make it fast (implement)", [scopeLabel("implement")]);
    host.addIssue({ title: "A person renamed this", body: splitNote(number), labels: [LABELS.candidate, scopeLabel("cli")] });
    await apply(host, number, resultFor("implement", "cli"));
    assert.equal(host.issue(number + 1).title, "A person renamed this");
    assert.equal((await host.issues.list(scopeLabel("cli"))).length, 1);
  });

  it("finishes the job and names the issue in the apply comment when the title edit fails", async () => {
    const { host, number } = titled("Make it fast (cli)", [scopeLabel("cli")]);
    host.issues.setTitle = async () => {
      throw new Error("the title edit failed");
    };
    await apply(host, number, resultFor("implement"));
    assert.equal(stageOf(host.issue(number).labels), "Specced");
    assert.equal(host.issue(number).title, "Make it fast (cli)");
    assert.match(host.issue(number).comments.at(-1) ?? "", /title edit failed/);
  });
});

describe("spec:blocked run again", () => {
  const RUN = "https://example.invalid/run/1";
  const retryLabels = [LABELS.recovered, LABELS.spec].sort();

  /** What a rerun must leave alone: the labels, the comments, and the dispatches. */
  const state = (host: FakeHost, number: number) => ({
    labels: [...host.issue(number).labels].sort(),
    comments: [...host.issue(number).comments],
    dispatches: [...host.dispatches],
  });

  /** Makes the next call to `host.issues.comment`, `host.issues.editLabels`, or `host.dispatch` throw once. Only the test wraps the method. */
  function failOnce(host: FakeHost, step: "comment" | "dispatch" | "editLabels"): void {
    const target = (step === "dispatch" ? host : host.issues) as unknown as Record<string, (...args: unknown[]) => Promise<void>>;
    const original = target[step]?.bind(target);
    target[step] = async () => {
      if (original !== undefined) target[step] = original;
      throw new Error(`the ${step} failed`);
    };
  }

  it("changes nothing when the same workflow run reports its failure twice (R-FACTORY-003)", async () => {
    const { host, number } = setup();
    await specBlocked(host, { issueNumber: number, runUrl: RUN });
    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    const afterFirst = state(host, number);
    await specBlocked(host, { issueNumber: number, runUrl: RUN });
    assert.deepEqual(state(host, number), afterFirst);
    assert.equal(afterFirst.comments.length, 1);
    assert.equal(afterFirst.dispatches.length, 1);
  });

  it("still blocks the issue on a real second failure from a different workflow run", async () => {
    const { host, number } = setup();
    await specBlocked(host, { issueNumber: number, runUrl: RUN });
    await specBlocked(host, { issueNumber: number, runUrl: "https://example.invalid/run/2" });
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.equal(host.issue(number).comments.length, 2);
    assert.equal(host.dispatches.length, 1);
  });

  for (const step of ["comment", "dispatch"] as const) {
    it(`finishes the retry on a rerun after the ${step} failed`, async () => {
      const { host, number } = setup();
      failOnce(host, step);
      await assert.rejects(specBlocked(host, { issueNumber: number, runUrl: RUN }), new RegExp(`the ${step} failed`));
      await specBlocked(host, { issueNumber: number, runUrl: RUN });
      assert.equal(host.issue(number).comments.length, 1);
      assert.equal(host.dispatches.length, 1);
      assert.deepEqual([...host.issue(number).labels].sort(), retryLabels);
    });
  }

  it("dispatches again on a rerun after the label edit failed, and never skips the dispatch", async () => {
    const { host, number } = setup();
    failOnce(host, "editLabels");
    await assert.rejects(specBlocked(host, { issueNumber: number, runUrl: RUN }), /the editLabels failed/);
    assert.equal(host.dispatches.length, 1);
    await specBlocked(host, { issueNumber: number, runUrl: RUN });
    assert.equal(host.issue(number).comments.length, 1);
    assert.equal(host.dispatches.length, 2);
    assert.deepEqual([...host.issue(number).labels].sort(), retryLabels);
  });

  it("finishes the block on a rerun after the label edit failed, with no dispatch", async () => {
    const { host, number } = setup();
    await specBlocked(host, { issueNumber: number, runUrl: RUN });
    failOnce(host, "editLabels");
    const second = "https://example.invalid/run/2";
    await assert.rejects(specBlocked(host, { issueNumber: number, runUrl: second }), /the editLabels failed/);
    await specBlocked(host, { issueNumber: number, runUrl: second });
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.equal(host.issue(number).comments.length, 2);
    assert.equal(host.dispatches.length, 1);
  });

  describe("an old run's job at a stage that moved on", () => {
    for (const [name, move] of [
      ["Specced after a finished retry", (host: FakeHost, number: number) => (host.issue(number).labels = [LABELS.candidate])],
      ["Respeccing after a finished retry", (host: FakeHost, number: number) => (host.issue(number).labels = [LABELS.spec, LABELS.recovered])],
      ["Queued because a person moved the issue", (host: FakeHost, number: number) => (host.issue(number).labels = [LABELS.implement])],
    ] as const) {
      it(`changes nothing at ${name}`, async () => {
        const { host, number } = setup();
        await specBlocked(host, { issueNumber: number, runUrl: RUN });
        move(host, number);
        const before = state(host, number);
        await specBlocked(host, { issueNumber: number, runUrl: RUN });
        assert.deepEqual(state(host, number), before);
      });
    }
  });

  describe("comments that aren't this run's comment", () => {
    it("ignores a person's comment that quotes the run URL and the retry text", async () => {
      const { host, number } = setup();
      host.addPersonComment(number, `The specifier failed, so the factory retries once.\n\n- The workflow run stopped before the specifier finished: ${RUN}`, "a-person");
      await specBlocked(host, { issueNumber: number, runUrl: RUN });
      assert.equal(stageOf(host.issue(number).labels), "Respeccing");
      assert.equal(host.issue(number).comments.length, 2);
      assert.equal(host.dispatches.length, 1);
    });

    for (const [first, second] of [
      ["https://example.invalid/run/1", "https://example.invalid/run/12"],
      ["https://example.invalid/run/12", "https://example.invalid/run/1"],
    ] as const) {
      it(`doesn't take the comment for ${first} as the comment for ${second}`, async () => {
        const { host, number } = setup();
        await specBlocked(host, { issueNumber: number, runUrl: first });
        await specBlocked(host, { issueNumber: number, runUrl: second });
        assert.equal(stageOf(host.issue(number).labels), "Blocked");
        assert.equal(host.issue(number).comments.length, 2);
      });
    }
  });
});

describe("specApply when a person edits the issue during the run", () => {
  const EDIT = "A person's edit made during the run.";

  /** The fixture issue and its decoy: a second issue with the body `it is slow`, at the same stage. */
  function decoySetup(): { host: FakeHost; number: number; decoy: number } {
    const { host, number } = setup();
    const decoy = host.addIssue({ title: "Make the gadget fast", body: "it is slow", labels: [LABELS.spec] });
    return { host, number, decoy };
  }

  const snapshot = (host: FakeHost, number: number) => ({ ...host.issue(number), labels: [...host.issue(number).labels], comments: [...host.issue(number).comments] });

  /** Runs the fetch and agent jobs on the issue, and returns what the apply job gets. */
  async function agentRun(host: FakeHost, number: number, output: () => string) {
    host.script("specifier", output);
    const fetched = await specFetch(host, { issueNumber: number });
    assert.ok(fetched.go);
    const result = await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
    return { issue: fetched.issue, result };
  }

  /** Runs `specApply` and returns the lines that it wrote to the run log. */
  async function applyLogged(host: FakeHost, input: Parameters<typeof specApply>[1]): Promise<string[]> {
    const lines: string[] = [];
    const log = mock.method(console, "log", (...args: unknown[]) => void lines.push(args.join(" ")));
    try {
      await specApply(host, input);
    } finally {
      log.mock.restore();
    }
    return lines;
  }

  const SPLIT = specs(["", GOOD], ["", GADGET]);

  /** What a skipped run must leave alone: the issue, the issue count, the dispatches, and the decoy. */
  async function assertWroteNothing(host: FakeHost, number: number, decoy: number, before: { issue: ReturnType<typeof snapshot>; decoy: ReturnType<typeof snapshot>; count: number }) {
    assert.deepEqual(snapshot(host, number), before.issue);
    assert.deepEqual(snapshot(host, decoy), before.decoy);
    assert.equal(host.issueStore.size, before.count);
    assert.deepEqual(host.dispatches, []);
    assert.deepEqual(host.blockedByStore.size, 0);
  }

  const takenOut = [
    ["Untracked, because a person removed agent: spec", []],
    ["Queued, because a person moved the issue", [LABELS.implement]],
  ] as const;

  for (const [name, labels] of takenOut) {
    it(`writes nothing, and logs one line, when the issue moved to ${name}`, async () => {
      const { host, number, decoy } = decoySetup();
      host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
      const { issue, result } = await agentRun(host, number, SPLIT);
      host.issue(number).labels = [...labels];
      host.issue(number).body = EDIT;
      const before = { issue: snapshot(host, number), decoy: snapshot(host, decoy), count: host.issueStore.size };

      const lines = await applyLogged(host, { issue, result });

      assert.equal(host.issue(number).body, EDIT);
      assert.deepEqual(lines, [`Skipping: issue #${number} is at stage ${stageOf(labels)}.`]);
      await assertWroteNothing(host, number, decoy, before);
    });
  }

  it("writes nothing when a result with an extra Spec and a Story arrives after the issue left the spec stage", async () => {
    const { host, number, decoy } = decoySetup();
    const story: Story = { title: "A Story", text: "## User story\nAs a user, I want it.\n\n## Acceptance criteria\n- [ ] It works.", blockedBy: { specIndexes: [], issues: [] } };
    const scoped = (text: string, scope: string): ScopedSpec => ({ text, scope, blockedBy: { specIndexes: [], issues: [] }, stories: [story] });
    const result: SpecResult = { ok: true, problems: [], specs: [scoped(GOOD, "widget"), scoped(GADGET, "gadget")] };
    const issue = await host.issues.view(number);
    host.issue(number).labels = [];
    const before = { issue: snapshot(host, number), decoy: snapshot(host, decoy), count: host.issueStore.size };

    const lines = await applyLogged(host, { issue, result });

    assert.deepEqual(lines, [`Skipping: issue #${number} is at stage Untracked.`]);
    await assertWroteNothing(host, number, decoy, before);
    assert.equal(host.parentStore.size, 0);
  });

  it("writes no comment, dispatch, or label change for a failed result at Untracked", async () => {
    const { host, number, decoy } = decoySetup();
    host.issue(number).labels = [];
    const before = { issue: snapshot(host, number), decoy: snapshot(host, decoy), count: host.issueStore.size };

    const lines = await applyLogged(host, { issue: await host.issues.view(number), result: { ok: false, problems: ["the specifier failed"] } });

    assert.deepEqual(lines, [`Skipping: issue #${number} is at stage Untracked.`]);
    await assertWroteNothing(host, number, decoy, before);
  });

  it("writes nothing for a failed result at Specced", async () => {
    const { host, number, decoy } = decoySetup();
    host.issue(number).labels = [LABELS.candidate];
    const before = { issue: snapshot(host, number), decoy: snapshot(host, decoy), count: host.issueStore.size };

    await applyLogged(host, { issue: await host.issues.view(number), result: { ok: false, problems: ["the specifier failed"] } });

    await assertWroteNothing(host, number, decoy, before);
  });

  it("still retries a failed result once through a dispatch at NeedsSpec", async () => {
    const { host, number, decoy } = decoySetup();
    const before = snapshot(host, decoy);

    await specApply(host, { issue: await host.issues.view(number), result: { ok: false, problems: ["the specifier failed"] } });

    assert.equal(stageOf(host.issue(number).labels), "Respeccing");
    assert.equal(host.issue(number).comments.length, 1);
    assert.equal(host.dispatches.length, 1);
    assert.deepEqual(snapshot(host, decoy), before);
  });

  it("keeps a note that a person edited during the run, at NeedsSpec", async () => {
    const { host, number, decoy } = decoySetup();
    const { issue, result } = await agentRun(host, number, reply(GOOD));
    host.issue(number).body = "the edited note";
    const before = snapshot(host, decoy);

    await specApply(host, { issue, result });

    const body = host.issue(number).body;
    assert.equal(stageOf(host.issue(number).labels), "Specced");
    assert.match(body, /<details>\n<summary>[^<]+<\/summary>\n\nthe edited note\n\n<\/details>$/);
    assert.doesNotMatch(body, /it is slow/);
    assert.deepEqual(snapshot(host, decoy), before);
  });

  it("keeps a note that a person edited during the run, at Respeccing", async () => {
    const { host, number, decoy } = decoySetup();
    host.issue(number).labels = [LABELS.spec, LABELS.recovered];
    const { issue, result } = await agentRun(host, number, reply(GOOD));
    host.issue(number).body = "the edited note";
    const before = snapshot(host, decoy);

    await specApply(host, { issue, result });

    assert.match(host.issue(number).body, /\n\nthe edited note\n\n<\/details>$/);
    assert.doesNotMatch(host.issue(number).body, /it is slow/);
    assert.deepEqual(snapshot(host, decoy), before);
  });

  it("keeps a person's edit to the Spec when the apply step runs again at Specced", async () => {
    const { host, number, decoy } = decoySetup();
    host.baseTree = { "pkg/widget/main.txt": "v1", "pkg/gadget/main.txt": "v1" };
    const { issue, result } = await agentRun(host, number, SPLIT);
    await specApply(host, { issue, result });
    const first = { labels: [...host.issue(number).labels].sort(), links: [...host.blockedByStore], comments: host.issue(number).comments.length, count: host.issueStore.size };
    host.issue(number).body = `${EDIT}\n\n${host.issue(number).body}`;
    const edited = host.issue(number).body;
    const before = snapshot(host, decoy);

    await specApply(host, { issue, result });

    assert.equal(host.issue(number).body, edited);
    assert.deepEqual([...host.issue(number).labels].sort(), first.labels);
    assert.deepEqual([...host.blockedByStore], first.links);
    assert.equal(host.issue(number).comments.length, first.comments);
    assert.equal(host.issueStore.size, first.count);
    assert.deepEqual(snapshot(host, decoy), before);
  });
});

describe("a usage limit in the spec flow", () => {
  const HOST_ERROR = (message: string) => `claude-code exited with code 1:\n${message}`;
  const LIMIT = HOST_ERROR("Claude AI usage limit reached|1700000000");
  const throwing = (message: string) => () => {
    throw new Error(message);
  };
  const SPEC_TRIGGER = (number: number) => ({ eventName: "issues" as const, eventLabel: LABELS.spec, issue: number });

  async function limitResult(host: FakeHost, number: number, message = LIMIT): Promise<{ issue: Awaited<ReturnType<typeof host.issues.view>>; result: SpecResult }> {
    host.script("specifier", throwing(message));
    const fetched = await specFetch(host, { issueNumber: number });
    assert.ok(fetched.go);
    const result = await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
    return { issue: fetched.issue, result };
  }

  it("parks the issue at NeedsSpec with one comment, no attempt spent, and no dispatch", async () => {
    const { host, number } = setup();
    host.script("specifier", throwing(LIMIT));
    await runSpec(host, config, SPEC_TRIGGER(number));
    const { labels, comments } = host.issue(number);
    assert.equal(stageOf(labels), "NeedsSpec");
    assert.ok(labels.includes(LABELS.waiting));
    assert.ok(!labels.includes(LABELS.recovered));
    assert.ok(!labels.includes(LABELS.blocked));
    assert.deepEqual(host.takeDispatches(), []);
    assert.equal(comments.length, 1);
    assert.match(comments[0] ?? "", /usage limit/);
    assert.doesNotMatch(comments[0] ?? "", /failed|retries once/);
  });

  it("keeps a Respeccing issue at Respeccing and parks it", async () => {
    const { host, number } = setup([LABELS.recovered]);
    host.script("specifier", throwing(LIMIT));
    await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
    const { labels } = host.issue(number);
    assert.equal(stageOf(labels), "Respeccing");
    assert.ok(labels.includes(LABELS.waiting));
    assert.ok(!labels.includes(LABELS.blocked));
    assert.deepEqual(host.takeDispatches(), []);
  });

  it("gives the reset time in UTC, and the time survives a JSON round trip of the result", async () => {
    const { host, number } = setup();
    const { issue, result } = await limitResult(host, number);
    await specApply(host, { issue, result: JSON.parse(JSON.stringify(result)) as SpecResult });
    assert.match(host.issue(number).comments.at(-1) ?? "", /2023-11-14 22:13 UTC/);
  });

  it("names no time when the message names none", async () => {
    const { host, number } = setup();
    const { issue, result } = await limitResult(host, number, HOST_ERROR("Claude AI usage limit reached"));
    await specApply(host, { issue, result });
    const comment = host.issue(number).comments.at(-1) ?? "";
    assert.match(comment, /usage limit/);
    assert.doesNotMatch(comment, /UTC|\d{4}-\d{2}-\d{2}/);
    assert.equal(comment, "The specifier hit a usage limit. The Spec request is waiting for the limit to reset.");
  });

  it("returns a limit result with no problems and the reset time as an ISO string", async () => {
    const { host, number } = setup();
    const { result } = await limitResult(host, number);
    assert.deepEqual(result, { ok: false, problems: [], limit: { resetsAt: "2023-11-14T22:13:20.000Z" } });
  });

  it("returns a limit result with an empty limit when the message names no time", async () => {
    const { host, number } = setup();
    const { result } = await limitResult(host, number, HOST_ERROR("Claude AI usage limit reached"));
    assert.deepEqual(result, { ok: false, problems: [], limit: {} });
  });

  it("writes the whole comment, with the reset time", async () => {
    const { host, number } = setup();
    const { issue, result } = await limitResult(host, number);
    await specApply(host, { issue, result });
    assert.deepEqual(host.issue(number).comments, ["The specifier hit a usage limit. The Spec request is waiting for the limit to reset. The limit resets at 2023-11-14 22:13 UTC."]);
  });

  it("adds the mark on a rerun after the label edit failed once following the comment", async () => {
    const { host, number } = setup();
    const { issue, result } = await limitResult(host, number);
    const edit = host.issues.editLabels.bind(host.issues);
    let failures = 1;
    host.issues.editLabels = async (target, change) => {
      if (failures-- > 0) throw new Error("the label edit failed");
      await edit(target, change);
    };
    await assert.rejects(specApply(host, { issue, result }), /the label edit failed/);
    assert.equal(host.issue(number).comments.length, 1);
    assert.ok(!host.issue(number).labels.includes(LABELS.waiting));
    await specApply(host, { issue, result });
    assert.ok(host.issue(number).labels.includes(LABELS.waiting));
  });

  it("holds one comment and one mark when the apply job runs twice on one limit result", async () => {
    const { host, number } = setup();
    const { issue, result } = await limitResult(host, number);
    await specApply(host, { issue, result });
    await specApply(host, { issue, result });
    assert.equal(host.issue(number).comments.length, 1);
    assert.equal(host.issue(number).labels.filter((label) => label === LABELS.waiting).length, 1);
  });

  it("runs the specifier again after limit-cleared, and the issue reaches Specced", async () => {
    const { host, number } = setup();
    host.script("specifier", throwing(LIMIT), reply(GOOD));
    await runSpec(host, config, SPEC_TRIGGER(number));
    await applyEvent(host, number, "limit-cleared");
    await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
    assert.equal(host.agentCalls.length, 2);
    assert.equal(stageOf(host.issue(number).labels), "Specced");
  });

  it("skips a marked issue in the fetch job, and the specifier doesn't run", async () => {
    const { host, number } = setup([LABELS.waiting]);
    host.script("specifier", reply(GOOD));
    await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
    assert.equal(host.agentCalls.length, 0);
    assert.equal(stageOf(host.issue(number).labels), "NeedsSpec");
  });

  it("counts a thrown error that quotes a limit message mid-line as an ordinary failure", async () => {
    const { host, number } = setup();
    host.script("specifier", throwing("the run said: Claude AI usage limit reached|1700000000"));
    await runSpec(host, config, SPEC_TRIGGER(number));
    const { labels } = host.issue(number);
    assert.equal(stageOf(labels), "Respeccing");
    assert.ok(!labels.includes(LABELS.waiting));
    assert.equal(host.takeDispatches().length, 1);
  });

  it("counts a returned output with no usable Spec as an ordinary failure, even with a limit message on its own line", async () => {
    const { host, number } = setup();
    host.script("specifier", () => "Claude AI usage limit reached|1700000000");
    await runSpec(host, config, SPEC_TRIGGER(number));
    const { labels } = host.issue(number);
    assert.equal(stageOf(labels), "Respeccing");
    assert.ok(!labels.includes(LABELS.waiting));
    assert.equal(host.takeDispatches().length, 1);
  });

  it("writes nothing for a limit result when the issue has left the spec stages", async () => {
    for (const labels of [[LABELS.implement], [LABELS.blocked], [LABELS.candidate]]) {
      const host = new FakeHost();
      const number = host.addIssue({ title: "Make the widget fast", body: "it is slow", labels: [LABELS.spec] });
      const { issue, result } = await limitResult(host, number);
      host.issue(number).labels = labels;
      await specApply(host, { issue, result });
      assert.deepEqual(host.issue(number).labels, labels);
      assert.deepEqual(host.issue(number).comments, []);
      assert.deepEqual(host.takeDispatches(), []);
    }
  });
});

describe("the spec message catalog", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const catalog = Object.keys(JSON.parse(readFileSync(join(root, "spec", "messages.json"), "utf8")) as Record<string, string>);
  const sources = readdirSync(join(root, "spec"))
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => readFileSync(join(root, "spec", name), "utf8"));
  /** The first argument of each `specMessage` call, up to its top-level comma or closing parenthesis. */
  const firstArguments = (source: string): string[] =>
    [...source.matchAll(/specMessage\(/g)].map((call) => {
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
  /** The keys that the spec code asks for: each dotted string literal in the first argument of a `specMessage` call. */
  const asked = sources.flatMap(firstArguments).flatMap((argument) => [...argument.matchAll(/"([A-Za-z]+(?:\.[A-Za-z]+)+)"/g)].map((literal) => literal[1] ?? ""));

  it("holds no key that the spec code doesn't use", () => {
    assert.deepEqual(
      catalog.filter((key) => !asked.includes(key)),
      [],
    );
  });

  it("lacks no key that the spec code asks for", () => {
    assert.deepEqual(
      asked.filter((key) => !catalog.includes(key)),
      [],
    );
  });

  it("words a scoped title so that the scope suffix parser can read it back", () => {
    const title = specMessage("title.scope", { title: "Speed up the widget", scope: "widget" });
    assert.deepEqual(
      stripScopeSuffixes(title, (scope) => scope === "widget"),
      { title: "Speed up the widget", lastScope: "widget" },
    );
  });
});
