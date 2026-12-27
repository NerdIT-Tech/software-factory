import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { LABELS } from "../shared/labels.ts";
import { stageOf } from "../shared/lifecycle.ts";
import { wake } from "../shared/wake.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";
import { FakeHost } from "./fake-host.ts";

// Every test passes the current time in, so none depends on the clock.
const NOW = new Date(Date.UTC(2023, 10, 15, 0, 0));
const PASSED = "The implementer hit a usage limit. The issue is waiting for the limit to reset. The limit resets at 2023-11-14 22:13 UTC.";
const FUTURE = "The specifier hit a usage limit. The Spec request is waiting for the limit to reset. The limit resets at 2023-11-15 10:00 UTC.";

function parked(host: FakeHost, labels: string[], comment = PASSED): number {
  return host.addIssue({ title: "x", body: "x", labels: [...labels, LABELS.waiting], comments: [comment] });
}

/** Runs `wake` and returns what it printed. */
async function run(host: FakeHost, now = NOW): Promise<string> {
  const lines: string[] = [];
  const log = mock.method(console, "log", (...args: unknown[]) => void lines.push(args.join(" ")));
  try {
    await wake(host, now);
  } finally {
    log.mock.restore();
  }
  return lines.join("\n");
}

describe("the wake job", () => {
  it("dispatches the spec workflow exactly once for NeedsSpec and Respeccing", async () => {
    const host = new FakeHost();
    const needs = parked(host, [LABELS.spec]);
    const respec = parked(host, [LABELS.spec, LABELS.recovered]);
    await run(host);
    assert.deepEqual(host.takeDispatches(), [
      { workflow: WORKFLOW_FILES.spec, inputs: { issue: String(needs) } },
      { workflow: WORKFLOW_FILES.spec, inputs: { issue: String(respec) } },
    ]);
    assert.equal(stageOf(host.issue(needs).labels), "NeedsSpec");
    assert.equal(stageOf(host.issue(respec).labels), "Respeccing");
    assert.ok(!host.issue(needs).labels.includes(LABELS.waiting));
    assert.ok(!host.issue(respec).labels.includes(LABELS.waiting));
  });

  it("dispatches nothing for Queued, Recovering, and any other stage, and only removes the mark", async () => {
    const host = new FakeHost();
    const numbers = [[LABELS.implement], [LABELS.implement, LABELS.recovered], [LABELS.candidate], [LABELS.blocked], []].map((labels) => parked(host, labels));
    await run(host);
    assert.deepEqual(host.takeDispatches(), []);
    assert.deepEqual(
      numbers.map((number) => host.issue(number).labels),
      [[LABELS.implement], [LABELS.implement, LABELS.recovered], [LABELS.candidate], [LABELS.blocked], []],
    );
  });

  it("changes nothing and dispatches nothing on a second run (R-FACTORY-003)", async () => {
    const host = new FakeHost();
    parked(host, [LABELS.spec]);
    parked(host, [LABELS.implement]);
    await run(host);
    host.takeDispatches();
    const before = JSON.stringify([...host.issueStore.values()]);
    await run(host);
    assert.deepEqual(host.takeDispatches(), []);
    assert.equal(JSON.stringify([...host.issueStore.values()]), before);
  });

  it("keeps the mark after a failure between the dispatch and the label edit, and the next run finishes", async () => {
    const host = new FakeHost();
    const number = parked(host, [LABELS.spec]);
    const edit = host.issues.editLabels.bind(host.issues);
    let failed = false;
    host.issues.editLabels = async (target, change) => {
      if (!failed) {
        failed = true;
        throw new Error("the label edit failed");
      }
      return edit(target, change);
    };
    await assert.rejects(run(host), new RegExp(`#${number}`));
    assert.equal(host.takeDispatches().length, 1);
    assert.ok(host.issue(number).labels.includes(LABELS.waiting));
    await run(host);
    assert.equal(host.takeDispatches().length, 1);
    assert.ok(!host.issue(number).labels.includes(LABELS.waiting));
  });

  it("lets the other issues finish when one fails, then fails and names the issue", async () => {
    const host = new FakeHost();
    const first = parked(host, [LABELS.implement]);
    const bad = parked(host, [LABELS.implement]);
    const last = parked(host, [LABELS.implement]);
    const edit = host.issues.editLabels.bind(host.issues);
    host.issues.editLabels = async (target, change) => {
      if (target === bad) throw new Error("the label edit failed");
      return edit(target, change);
    };
    await assert.rejects(run(host), (error: Error) => error.message.includes(`#${bad}`) && !error.message.includes(`#${first}`) && !error.message.includes(`#${last}`));
    assert.ok(!host.issue(first).labels.includes(LABELS.waiting));
    assert.ok(host.issue(bad).labels.includes(LABELS.waiting));
    assert.ok(!host.issue(last).labels.includes(LABELS.waiting));
  });

  it("logs each woken issue, and each issue left alone with its reset time", async () => {
    const host = new FakeHost();
    const woken = parked(host, [LABELS.implement]);
    const waiting = parked(host, [LABELS.spec], FUTURE);
    const lines = (await run(host)).split("\n");
    assert.equal(lines.length, 2);
    assert.ok(lines.some((line) => line.includes(`#${woken}`) && !line.includes("2023-11-14")));
    assert.ok(lines.some((line) => line.includes(`#${waiting}`) && line.includes("2023-11-15 10:00 UTC")));
  });
});
