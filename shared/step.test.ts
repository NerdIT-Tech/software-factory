import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FakeHost } from "../test/fake-host.ts";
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

  it("gives a deterministic step no model runner, but the rest of the host, and an agentic step the runner", async () => {
    const host = new FakeHost();
    const seen: Record<string, unknown> = {};
    const group = stepGroup(
      "access",
      deterministicStep("plain", async (input: null, step) => {
        seen["plain"] = (step as { agent?: unknown }).agent !== undefined;
        seen["base"] = await step.git.mergeBase("main", "feature");
        seen["issues"] = step.issues === host.issues;
        return input;
      }),
      agenticStep("model", (input: null, step) => {
        seen["model"] = (step as { agent?: unknown }).agent !== undefined;
        return input;
      }),
    );
    await group.run(host, null);
    assert.deepEqual(seen, { plain: false, base: "base", issues: true, model: true });
  });
});
