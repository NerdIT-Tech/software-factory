import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FakeHost } from "../testing.ts";
import { agenticStep, deterministicStep, StepError, stepGroup } from "./step.ts";

describe("stepGroup", () => {
  it("runs the steps in order and passes each output to the next", async () => {
    const group = stepGroup(
      "numbers",
      deterministicStep("double", (input: number) => input * 2),
      deterministicStep("describe", async (input: number) => `got ${input}`),
    );
    assert.equal(await group.run(new FakeHost(), 4), "got 8");
  });

  it("names the step that threw", async () => {
    const group = stepGroup(
      "numbers",
      deterministicStep("first", (input: number) => input),
      deterministicStep("second", (): number => {
        throw new Error("boom");
      }),
    );
    await assert.rejects(group.run(new FakeHost(), 1), (error: unknown) => {
      assert.ok(error instanceof StepError);
      assert.equal(error.step, "second");
      assert.equal(error.group, "numbers");
      assert.match(error.message, /second/);
      assert.equal((error.cause as Error).message, "boom");
      return true;
    });
  });

  it("gives a deterministic step no model runner and an agentic step one", async () => {
    const seen: Record<string, boolean> = {};
    const group = stepGroup(
      "access",
      deterministicStep("plain", (input: null, host) => {
        seen["plain"] = (host as { agent?: unknown }).agent !== undefined;
        return input;
      }),
      agenticStep("model", (input: null, host) => {
        seen["model"] = host.agent !== undefined;
        return input;
      }),
    );
    await group.run(new FakeHost(), null);
    assert.deepEqual(seen, { plain: false, model: true });
  });

  it("lets a deterministic step use every other host member", async () => {
    const host = new FakeHost();
    const group = stepGroup(
      "access",
      deterministicStep("plain", async (_input: null, step) => ({ base: await step.git.mergeBase("main", "feature"), issues: step.issues === host.issues })),
    );
    assert.deepEqual(await group.run(host, null), { base: "base", issues: true });
  });
});
