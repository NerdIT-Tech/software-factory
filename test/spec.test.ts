import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LABELS } from "../shared/labels.ts";
import { stageOf } from "../shared/lifecycle.ts";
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

function setup(): { host: FakeHost; number: number } {
  const host = new FakeHost();
  host.baseTree = { "pkg/widget/main.txt": "v1" };
  const number = host.addIssue({ title: "Make the widget fast", body: "it is slow", labels: [LABELS.spec] });
  return { host, number };
}

describe("the spec flow", () => {
  it("writes the spec above the original note and moves the issue to Specced", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    const issue = host.issue(number);
    assert.equal(stageOf(issue.labels), "Specced");
    assert.match(issue.body, /^## Problem statement/);
    assert.match(issue.body, /## Original note\n\nit is slow$/);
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
    assert.ok(call?.permissions.deny.includes("Edit"));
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

  it("skips an issue that isn't waiting for a spec", async () => {
    const { host, number } = setup();
    host.issue(number).labels = [LABELS.candidate];
    await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
    assert.deepEqual(host.agentCalls, []);
  });
});
