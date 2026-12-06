// The command-line surface: `tsx run.ts <job>` and the
// `software-factory <job>` command must run the same jobs, and the package
// manifest must export only the entry points an adopter imports.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { jobNames } from "../cli.ts";

const base = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = base;
const tsx = join(base, "node_modules", ".bin", "tsx");

const RUN = "run.ts";
const BIN = "bin/software-factory.mjs";

type Run = { status: number | null; stdout: string; stderr: string };

function run(entry: string, args: string[], env: Record<string, string> = {}): Run {
  const result = spawnSync(tsx, [join(base, entry), ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GITHUB_REPOSITORY: "owner/name", ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** The job names that an unknown-job error lists. */
function listedJobs(result: Run): string[] {
  const match = /^Error: unknown job .* Jobs: (.+)$/m.exec(result.stderr);
  assert.ok(match, `expected a job list in: ${result.stderr}`);
  return (match[1] as string).trim().split(", ");
}

/** Every job name that the factory workflows pass to run.ts. */
function workflowJobs(): string[] {
  const dir = join(root, ".github", "workflows");
  const names = readdirSync(dir)
    .filter((file) => /^factory-.*\.yml$/.test(file))
    .flatMap((file) => [...readFileSync(join(dir, file), "utf8").matchAll(/run\.ts ([\w:]+)/g)].map((m) => m[1] as string));
  return [...new Set(names)];
}

describe("an unknown job", () => {
  it("fails through run.ts and the command with the same job list", () => {
    const fromRun = run(RUN, ["no-such-job"]);
    const fromBin = run(BIN, ["no-such-job"]);
    assert.notEqual(fromRun.status, 0);
    assert.notEqual(fromBin.status, 0);
    assert.match(fromRun.stderr, /unknown job "no-such-job"/);
    assert.match(fromBin.stderr, /unknown job "no-such-job"/);
    assert.deepEqual(listedJobs(fromBin), listedJobs(fromRun));
  });

  it("fails through the installed command the way an adopter runs it", () => {
    // An adopter's `npm ci` links the command into node_modules/.bin. Build the
    // same layout in a temporary directory, so the test needs no install.
    const adopter = mkdtempSync(join(tmpdir(), "cli-adopter-"));
    mkdirSync(join(adopter, "node_modules", ".bin"), { recursive: true });
    const command = join(adopter, "node_modules", ".bin", "software-factory");
    symlinkSync(join(base, BIN), command);
    const result = spawnSync(process.execPath, [command, "no-such-job"], {
      cwd: adopter,
      encoding: "utf8",
      env: { ...process.env, GITHUB_REPOSITORY: "owner/name" },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unknown job "no-such-job"/);
    assert.deepEqual(listedJobs(result), listedJobs(run(RUN, ["no-such-job"])));
  });

  it("is reported before any job needs its environment", () => {
    const result = run(RUN, ["no-such-job"], { GITHUB_REPOSITORY: "" });
    assert.match(result.stderr, /unknown job/);
  });
});

describe("the job list", () => {
  it("covers every job that a factory workflow runs", () => {
    const listed = listedJobs(run(RUN, ["no-such-job"]));
    assert.ok(workflowJobs().length > 0);
    assert.deepEqual(
      workflowJobs().filter((job) => !listed.includes(job)),
      [],
    );
  });
});

describe("the manifest", () => {
  it("lists exactly its job names in the unknown-job error", () => {
    assert.deepEqual(listedJobs(run(RUN, ["no-such-job"])), jobNames());
  });

  it("fails a job without a required input and names the variable", () => {
    const result = run(RUN, ["spec:blocked"], { RUN_URL: "https://example.test/run" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /ISSUE_NUMBER/);
  });

  it("keeps the wording for an input of the wrong form", () => {
    assert.match(run(RUN, ["review:prepare"], { PR_NUMBER: "x", FACTORY_APP_SLUG: "a", OUT_DIR: "/tmp/x" }).stderr, /PR_NUMBER must be a positive integer/);
    assert.match(run(RUN, ["address:prepare"], { PR_NUMBER: "1", REVIEW_RUN: "abc", OUT_DIR: "/tmp/x" }).stderr, /REVIEW_RUN must be a run id/);
  });
});

describe("the gate job", () => {
  it("writes the same step output through run.ts and the command", () => {
    const outputs = [RUN, BIN].map((entry) => {
      const file = join(mkdtempSync(join(tmpdir(), "cli-gate-")), "out");
      const env = { FLOW: "spec", EVENT_NAME: "issues", EVENT_LABEL: "no-such-label", GITHUB_OUTPUT: file };
      const result = run(entry, ["gate"], env);
      assert.equal(result.status, 0, result.stderr);
      return readFileSync(file, "utf8");
    });
    assert.match(outputs[0] as string, /^go=/m);
    assert.equal(outputs[1], outputs[0]);
  });
});

describe("the package manifest", () => {
  const manifest = JSON.parse(readFileSync(join(base, "package.json"), "utf8")) as {
    exports: Record<string, string>;
    bin: Record<string, string>;
    dependencies: Record<string, string>;
    scripts: Record<string, string>;
  };

  it("exports only the contract and testing entry points", () => {
    assert.deepEqual(Object.keys(manifest.exports).sort(), ["./contract", "./testing"]);
  });

  it("points every export and bin at an existing file", () => {
    for (const target of [...Object.values(manifest.exports), ...Object.values(manifest.bin)]) {
      assert.ok(existsSync(join(base, target)), `${target} doesn't exist`);
    }
  });

  it("declares the software-factory command", () => {
    assert.deepEqual(Object.keys(manifest.bin), ["software-factory"]);
  });

  it("needs no build step and runs through tsx", () => {
    assert.ok(manifest.dependencies["tsx"], "tsx must be a runtime dependency");
    assert.equal(manifest.scripts["build"], undefined);
    assert.equal(manifest.scripts["prepare"], undefined);
  });
});
