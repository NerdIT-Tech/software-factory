// `exec` keeps a multi-byte character intact when the program writes it in more than one chunk.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { exec } from "./exec.ts";

const run = (script: string) => exec(process.execPath, ["-e", script]);

describe("exec", () => {
  it("returns a multi-byte character that the program writes to standard output in two chunks", async () => {
    const { stdout } = await run(`
      process.stdout.write(Buffer.from([0xc3]));
      setTimeout(() => process.stdout.write(Buffer.from([0xa9])), 100);
    `);
    assert.equal(stdout, "é");
  });

  it("quotes a multi-byte character from standard error in the failure message when the program writes it in two chunks", async () => {
    await assert.rejects(
      run(`
        process.stderr.write(Buffer.from([0xc3]));
        setTimeout(() => {
          process.stderr.write(Buffer.from([0xa9]));
          process.exitCode = 2;
        }, 100);
      `),
      (error: Error) => {
        assert.ok(error.message.includes("é"), error.message);
        assert.ok(!error.message.includes("�"), error.message);
        return true;
      },
    );
  });

  it("returns a large output of two-byte characters after a one-byte character exactly", async () => {
    const { stdout } = await run(`process.stdout.write("x" + "é".repeat(400000));`);
    assert.equal(stdout, "x" + "é".repeat(400000));
  });
});
