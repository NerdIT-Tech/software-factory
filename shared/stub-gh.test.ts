// The stub `gh` that the real host's tests share.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gh } from "./gh.ts";
import { withStubGh } from "./stub-gh.ts";

describe("the stub gh", () => {
  it("records each call's arguments and standard input, and replays the saved reply", async () => {
    const { result, calls } = await withStubGh(
      [
        { args: ["issue", "view", "7"], reply: { stdout: "the issue" } },
        { args: ["api", "--input", "-"], reply: { stdout: "out", stderr: "err", exitCode: 3 } },
      ],
      async () => ({
        first: await gh(["issue", "view", "7"]),
        second: await gh(["api", "--input", "-"], { input: "payload", allowFailure: true }),
      }),
    );
    assert.deepEqual(result.first, { stdout: "the issue", exitCode: 0 });
    assert.deepEqual(result.second, { stdout: "out", exitCode: 3 });
    assert.deepEqual(calls, [
      { args: ["issue", "view", "7"], input: "" },
      { args: ["api", "--input", "-"], input: "payload" },
    ]);
  });

  it("records a large multi-byte standard input exactly", async () => {
    const input = "x" + "é".repeat(400000);
    const { calls } = await withStubGh([{ args: ["api", "--input", "-"] }], async () => {
      await gh(["api", "--input", "-"], { input });
    });
    assert.deepEqual(calls, [{ args: ["api", "--input", "-"], input }]);
  });

  it("records the GH_TOKEN that each call receives, apart from its arguments and standard input", async () => {
    const ambient = process.env["GH_TOKEN"];
    delete process.env["GH_TOKEN"];
    try {
      const { tokens, calls } = await withStubGh([{ args: ["pr", "create"] }, { args: ["pr", "list"] }], async () => {
        await gh(["pr", "create"], { env: { GH_TOKEN: "push-token" } });
        await gh(["pr", "list"]);
      });
      assert.deepEqual(tokens, ["push-token", undefined]);
      assert.deepEqual(calls, [
        { args: ["pr", "create"], input: "" },
        { args: ["pr", "list"], input: "" },
      ]);
    } finally {
      if (ambient !== undefined) process.env["GH_TOKEN"] = ambient;
    }
  });

  it("replays the saved standard error as the message of a failing call", async () => {
    await withStubGh([{ args: ["issue", "view", "7"], reply: { stderr: "boom", exitCode: 1 } }], async () => {
      await assert.rejects(gh(["issue", "view", "7"]), /exit code 1: boom/);
    });
  });

  it("fails a call that no saved reply matches, and names the call", async () => {
    await assert.rejects(
      withStubGh([{ args: ["issue", "view", "7"], reply: { stdout: "x" } }], async () => {
        await assert.rejects(gh(["issue", "view", "8"]), /no saved reply for: gh issue view 8/);
      }),
      /gh issue view 8/,
    );
  });

  it("fails the test for an unplanned call even when the caller allows failure", async () => {
    await assert.rejects(
      withStubGh([], async () => {
        await gh(["label", "create", "x"], { allowFailure: true });
      }),
      /unplanned gh call: gh label create x/,
    );
  });

  it("answers each saved reply once", async () => {
    await assert.rejects(
      withStubGh([{ args: ["issue", "view", "7"], reply: { stdout: "x" } }], async () => {
        await gh(["issue", "view", "7"]);
        await gh(["issue", "view", "7"], { allowFailure: true });
      }),
      /unplanned gh call: gh issue view 7/,
    );
  });

  it("restores PATH after a test body that fails", async () => {
    const before = process.env["PATH"];
    await assert.rejects(
      withStubGh([], async () => {
        assert.notEqual(process.env["PATH"], before);
        throw new Error("the body failed");
      }),
      /the body failed/,
    );
    assert.equal(process.env["PATH"], before);
  });
});
