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

function setup(labels: string[] = []): { host: FakeHost; number: number } {
  const host = new FakeHost();
  host.baseTree = { "pkg/widget/main.txt": "v1" };
  const number = host.addIssue({ title: "Make the widget fast", body: "it is slow", labels: [LABELS.spec, ...labels] });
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

  it("gives a bug the bug Spec template, with no user stories", async () => {
    const { host, number } = setup(["bug"]);
    host.script("specifier", reply(BUG));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.equal(stageOf(host.issue(number).labels), "Specced");
    const prompt = host.agentCalls[0]?.prompt ?? "";
    assert.doesNotMatch(prompt, /User stories/);
    assert.match(prompt, /### Testing decisions/);
  });

  it("accepts a spec that includes an optional section or leaves it out", async () => {
    for (const spec of [BUG, `${BUG}\n## Out of scope\n- Other widgets.\n`]) {
      const { host, number } = setup(["bug"]);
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

  it("gives an issue with no template rule the full Spec template", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(BUG));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.match(host.agentCalls[0]?.prompt ?? "", /### User stories/);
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

  describe("when the change spans several scopes", () => {
    const forScope = (name: string) => GOOD.replaceAll("widget", name);
    const SCOPES = ["widget", "gadget", "gizmo"];

    function split(count: number): { host: FakeHost; number: number } {
      const host = new FakeHost();
      host.baseTree = Object.fromEntries(SCOPES.map((name) => [`pkg/${name}/main.txt`, "v1"]));
      const number = host.addIssue({ title: "Make it fast", body: "it is slow", labels: [LABELS.spec] });
      host.script("specifier", () => `<specs>${SCOPES.slice(0, count).map((name) => `<spec>\n${forScope(name)}\n</spec>`).join("\n")}</specs>`);
      return { host, number };
    }

    const trigger = (number: number) => ({ eventName: "issues", eventLabel: LABELS.spec, issue: number }) as const;

    it("blocks the new issue by the origin issue", async () => {
      const { host, number } = split(2);
      await runSpec(host, config, trigger(number));
      assert.deepEqual((await host.issues.view(number + 1)).blockedBy, [number]);
    });

    it("blocks each new issue by the origin issue only", async () => {
      const { host, number } = split(3);
      await runSpec(host, config, trigger(number));
      assert.deepEqual((await host.issues.view(number + 1)).blockedBy, [number]);
      assert.deepEqual((await host.issues.view(number + 2)).blockedBy, [number]);
      assert.deepEqual((await host.issues.view(number)).blockedBy, []);
    });

    it("lists a blocker on both view and list", async () => {
      const { host, number } = split(2);
      await runSpec(host, config, trigger(number));
      const listed = (await host.issues.list(LABELS.candidate)).find((issue) => issue.number === number + 1);
      assert.deepEqual(listed?.blockedBy, [number]);
    });

    it("stops listing a blocker that closes", async () => {
      const { host, number } = split(2);
      await runSpec(host, config, trigger(number));
      host.issue(number).state = "closed";
      assert.deepEqual((await host.issues.view(number + 1)).blockedBy, []);
      const listed = (await host.issues.list(LABELS.candidate)).find((issue) => issue.number === number + 1);
      assert.deepEqual(listed?.blockedBy, []);
    });

    it("keeps the spec and the extra issue when the link fails, and names the issue in the comment", async () => {
      const { host, number } = split(2);
      host.failBlockers = true;
      await runSpec(host, config, trigger(number));
      assert.equal(stageOf(host.issue(number).labels), "Specced");
      assert.match(host.issue(number).body, /pkg\/widget\/main\.txt/);
      assert.equal(host.issue(number + 1).title, "Make it fast (gadget)");
      assert.deepEqual((await host.issues.view(number + 1)).blockedBy, []);
      assert.match(host.issue(number).comments.at(-1) ?? "", new RegExp(`#${number + 1}\\b.*by hand`));
    });
  });

  it("gives no issue a blocker when the spec doesn't split", async () => {
    const { host, number } = setup();
    host.script("specifier", reply(GOOD));
    await runSpec(host, config, { eventName: "issues", eventLabel: LABELS.spec, issue: number });
    assert.deepEqual([...host.issueStore.keys()], [number]);
    assert.deepEqual((await host.issues.view(number)).blockedBy, []);
  });

  it("skips an issue that isn't waiting for a spec", async () => {
    const { host, number } = setup();
    host.issue(number).labels = [LABELS.candidate];
    await runSpec(host, config, { eventName: "workflow_dispatch", issue: number });
    assert.deepEqual(host.agentCalls, []);
  });
});
