// A stub `gh` for tests. For one test body, it puts a recording `gh` first on
// `PATH`. The real host reaches `gh` through `exec`, which finds it on `PATH`,
// so the host runs unchanged. The stub records each call's arguments, standard
// input, and `GH_TOKEN`, replays a saved reply, and never forwards a call to
// the real `gh`, so a test needs no network.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What the stub prints and returns for one call. Each part defaults to empty, and the exit code to 0. */
export interface StubReply {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number;
}

/** A call that a test plans: the stub answers a call with exactly these arguments with `reply`, once. */
export interface PlannedCall {
  readonly args: readonly string[];
  readonly reply?: StubReply;
}

export interface RecordedCall {
  readonly args: readonly string[];
  /** The standard input, or "" when the caller sent none. */
  readonly input: string;
}

interface LoggedCall extends RecordedCall {
  /** The `GH_TOKEN` that the call received, or undefined when its environment had none. */
  readonly token?: string;
  readonly planned: boolean;
}

/** The stub's program. It reads the plan, answers the first unused saved reply that matches, and logs the call. */
const STUB = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
(async () => {
  const dir = __dirname;
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) input += chunk;
  const args = process.argv.slice(2);
  const plan = JSON.parse(fs.readFileSync(path.join(dir, "plan.json"), "utf8"));
  const usedFile = path.join(dir, "used.json");
  const used = fs.existsSync(usedFile) ? JSON.parse(fs.readFileSync(usedFile, "utf8")) : [];
  const index = plan.findIndex((call, i) => !used.includes(i) && JSON.stringify(call.args) === JSON.stringify(args));
  const token = process.env.GH_TOKEN;
  fs.appendFileSync(path.join(dir, "calls.jsonl"), JSON.stringify({ args, input, token, planned: index !== -1 }) + "\\n");
  if (index === -1) {
    process.stderr.write("stub gh: no saved reply for: gh " + args.join(" ") + "\\n");
    process.exit(99);
  }
  fs.writeFileSync(usedFile, JSON.stringify([...used, index]));
  const reply = plan[index].reply || {};
  process.stdout.write(reply.stdout || "");
  process.stderr.write(reply.stderr || "");
  process.exit(reply.exitCode || 0);
})();
`;

/**
 * Runs `body` with the stub first on `PATH`, and returns what `body` returned
 * with the calls that the stub recorded, in order, and the `GH_TOKEN` that each
 * call received (`tokens[i]` belongs to `calls[i]`). `PATH` is restored when
 * `body` fails too. Throws when `body` makes a call that `plan` doesn't cover,
 * even if the caller swallowed the failure, so no call goes unasserted.
 */
export async function withStubGh<T>(plan: readonly PlannedCall[], body: () => Promise<T>): Promise<{ result: T; calls: RecordedCall[]; tokens: (string | undefined)[] }> {
  const dir = mkdtempSync(join(tmpdir(), "stub-gh-"));
  const path = process.env["PATH"];
  try {
    writeFileSync(join(dir, "plan.json"), JSON.stringify(plan));
    writeFileSync(join(dir, "gh"), STUB, { mode: 0o755 });
    process.env["PATH"] = `${dir}:${path ?? ""}`;
    const result = await body();
    const recorded = readCalls(join(dir, "calls.jsonl"));
    const unplanned = recorded.find((call) => !call.planned);
    if (unplanned !== undefined) throw new Error(`unplanned gh call: gh ${unplanned.args.join(" ")}`);
    return { result, calls: recorded.map(({ args, input }) => ({ args, input })), tokens: recorded.map((call) => call.token) };
  } finally {
    if (path === undefined) delete process.env["PATH"];
    else process.env["PATH"] = path;
    rmSync(dir, { recursive: true, force: true });
  }
}

function readCalls(file: string): LoggedCall[] {
  try {
    return readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as LoggedCall);
  } catch {
    return [];
  }
}
