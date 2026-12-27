// The command-line surface: `tsx run.ts <job>` and the
// `software-factory <job>` command must run the same jobs, and the package
// manifest must export only the entry points an adopter imports.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { createIo, runJob } from "../cli.ts";
import { branchFor } from "../shared/branch.ts";
import { LABELS } from "../shared/labels.ts";
import { effectiveEnv, jobNames, MANIFEST, SHARED_ENV } from "../shared/manifest.ts";
import { specBaseMarker, STORY_MARKER } from "../shared/relationships.ts";
import { recordShadow } from "../shared/trust-shadow.ts";
import { FakeHost } from "./fake-host.ts";
import { fixtureConfig } from "./fixture-config.ts";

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
    assert.deepEqual(listedJobs(run(BIN, ["no-such-job"])), jobNames());
  });

  it("gives every job the settings that all jobs share, and a job's own declaration wins", () => {
    assert.deepEqual(Object.keys(effectiveEnv(MANIFEST.closeout)).sort(), [...Object.keys(SHARED_ENV), ...Object.keys(MANIFEST.closeout.env)].sort());
    assert.equal(effectiveEnv(MANIFEST["review:prepare"])["FACTORY_APP_SLUG"]?.required, true);
  });

  it("fails a job without a required input and names the variable", () => {
    const result = run(RUN, ["spec:blocked"], { RUN_URL: "https://example.test/run" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /ISSUE_NUMBER/);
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

describe("the gate job entry", () => {
  /** Runs the gate through the job entry and returns its `go` output. */
  async function go(env: Record<string, string>): Promise<string | undefined> {
    const file = join(mkdtempSync(join(tmpdir(), "cli-gate-")), "out");
    const full = { GITHUB_REPOSITORY: "owner/name", ...env, GITHUB_OUTPUT: file };
    await runJob("gate", createIo(MANIFEST.gate, full), { host: new FakeHost(), config: fixtureConfig });
    return /^go=(.*)$/m.exec(readFileSync(file, "utf8"))?.[1];
  }

  const implement = { FLOW: "implement" };
  const spec = { FLOW: "spec" };

  it("opens the implement gate for a closed issue with no label", async () => {
    assert.equal(await go({ ...implement, EVENT_NAME: "issues", EVENT_ACTION: "closed", EVENT_LABEL: "" }), "true");
  });

  it("opens the implement gate for a closed issue with an unrelated label", async () => {
    assert.equal(await go({ ...implement, EVENT_NAME: "issues", EVENT_ACTION: "closed", EVENT_LABEL: "bug" }), "true");
  });

  it("opens the implement gate for a schedule", async () => {
    assert.equal(await go({ ...implement, EVENT_NAME: "schedule" }), "true");
  });

  it("opens the implement gate for the trigger label", async () => {
    assert.equal(await go({ ...implement, EVENT_NAME: "issues", EVENT_ACTION: "labeled", EVENT_LABEL: LABELS.implement }), "true");
  });

  it("keeps the implement gate shut for another label", async () => {
    assert.equal(await go({ ...implement, EVENT_NAME: "issues", EVENT_ACTION: "labeled", EVENT_LABEL: "bug" }), "false");
  });

  it("opens the implement gate for the trigger label when no action is given", async () => {
    assert.equal(await go({ ...implement, EVENT_NAME: "issues", EVENT_LABEL: LABELS.implement }), "true");
  });

  it("keeps the spec gate shut for a closed issue", async () => {
    assert.equal(await go({ ...spec, EVENT_NAME: "issues", EVENT_ACTION: "closed", EVENT_LABEL: "" }), "false");
  });

  it("keeps the spec gate shut for a schedule", async () => {
    assert.equal(await go({ ...spec, EVENT_NAME: "schedule" }), "false");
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

describe("the closeout job", () => {
  const RECORD_PREFIX = "<!-- factory-compare:v1 ";

  /** A pull request on `branch` that a person approved and merged, with a shadow verdict that the factory would merge it. */
  async function mergedPr(host: FakeHost, branch: string): Promise<number> {
    host.commit(branch, "feat: x", { "pkg/a/code.txt": "x" });
    const pr = host.addPr({ title: "feat: x", body: "", branch });
    host.approve(pr);
    host.close(pr, true);
    await recordShadow(host, pr, [
      {
        slice: { decision: "merge-approval", door: "two-way", tier: "open" },
        headSha: `${branch}@1`,
        verdict: "approve",
        at: "2026-01-01T00:00:00.000Z",
        reviewUrl: "https://example.invalid/review/1",
      },
    ]);
    return pr;
  }

  /** Runs the job entry the way the command does: declared environment variables in, the host and config as context. */
  function closeoutJob(host: FakeHost, pr: number, branch: string): Promise<void> {
    const env = { PR_NUMBER: String(pr), PR_BRANCH: branch, PR_MERGED: "true" };
    return runJob("closeout", createIo(MANIFEST.closeout, env), { host, config: fixtureConfig });
  }

  const recordsOn = (host: FakeHost, pr: number): string[] => host.pr(pr).comments.filter((body) => body.startsWith(RECORD_PREFIX));

  it("writes the comparison record and moves the labels of a closed agent pull request", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "x", body: "x", labels: [LABELS.prOpen, LABELS.candidate] });
    const branch = branchFor(issue);
    const pr = await mergedPr(host, branch);
    await closeoutJob(host, pr, branch);
    assert.equal(recordsOn(host, pr).length, 1);
    assert.deepEqual(host.issue(issue).labels, []);
  });

  it("writes the comparison record and leaves every issue's labels alone for a non-agent branch", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "x", body: "x", labels: [LABELS.prOpen, LABELS.candidate] });
    const pr = await mergedPr(host, `feature/issue-${issue}`);
    await closeoutJob(host, pr, `feature/issue-${issue}`);
    assert.equal(recordsOn(host, pr).length, 1);
    assert.deepEqual(host.issue(issue).labels, [LABELS.prOpen, LABELS.candidate]);
  });

  it("fails the job after the labels moved when the comparison fails, and a rerun writes the record", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "x", body: "x", labels: [LABELS.prOpen, LABELS.candidate] });
    const branch = branchFor(issue);
    const pr = await mergedPr(host, branch);
    host.failPrReads = true;
    await assert.rejects(closeoutJob(host, pr, branch));
    assert.deepEqual(host.issue(issue).labels, []);
    assert.equal(recordsOn(host, pr).length, 0);
    host.failPrReads = false;
    await closeoutJob(host, pr, branch);
    assert.equal(recordsOn(host, pr).length, 1);
    assert.deepEqual(host.issue(issue).labels, []);
  });
});

describe("the wake job", () => {
  it("is in the manifest with the default credential and no model credential (R-FACTORY-003)", () => {
    assert.equal(MANIFEST.wake.credential, "default");
    assert.deepEqual(MANIFEST.wake.permissions, { contents: "read", issues: "write", actions: "write" });
  });

  it("wakes a Parked issue through the job entry", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "x", body: "x", labels: [LABELS.implement, LABELS.waiting], comments: ["The implementer hit a usage limit. The issue is waiting for the limit to reset. The limit resets at 2000-01-01 00:00 UTC."] });
    const log = mock.method(console, "log", () => undefined);
    try {
      await runJob("wake", createIo(MANIFEST.wake, {}), { host, config: fixtureConfig });
    } finally {
      log.mock.restore();
    }
    assert.deepEqual(host.issue(issue).labels, [LABELS.implement]);
  });
});

describe("the settle job", () => {
  /** Runs the job entry the way the command does, and returns what it printed. */
  async function settleJob(host: FakeHost): Promise<string> {
    const lines: string[] = [];
    const log = mock.method(console, "log", (...args: unknown[]) => void lines.push(args.join(" ")));
    try {
      await runJob("implement:settle", createIo(MANIFEST["implement:settle"], {}), { host, config: fixtureConfig });
    } finally {
      log.mock.restore();
    }
    return lines.join("\n");
  }

  it("closes a Parent whose Story closed as completed and logs it, and a second run changes nothing", async () => {
    const host = new FakeHost();
    const spec = `${specBaseMarker("abc1234")}\n## Problem statement\nx\n`;
    const parent = host.addIssue({ title: "The Parent", body: spec, labels: [LABELS.candidate] });
    const story = host.addIssue({ title: "The Story", body: `${STORY_MARKER}\n${spec}`, state: "closed", closeReason: "completed" });
    host.parentStore.set(story, parent);

    assert.match(await settleJob(host), new RegExp(`#${parent} closed`));
    assert.equal(host.issue(parent).state, "closed");

    const settled = JSON.stringify([...host.issueStore.values()]);
    assert.equal(await settleJob(host), "no Parent to settle");
    assert.equal(JSON.stringify([...host.issueStore.values()]), settled);
  });
});

describe("the job summary of the claim and next jobs", () => {
  const SPEC = "## Problem statement\nx\n\n## Files\n- pkg/widget/main.txt\n\n## Acceptance criteria\n- [ ] It works.\n";
  const JOBS = ["implement:claim", "implement:next"] as const;

  function queued(host: FakeHost, title: string): number {
    return host.addIssue({ title, body: SPEC, labels: [LABELS.implement] });
  }

  async function blockerOf(host: FakeHost, number: number): Promise<number> {
    const blocker = host.addIssue({ title: "The Blocker", body: "text" });
    await host.issues.addBlockedBy(number, blocker);
    return blocker;
  }

  /** Runs `job` through the dispatch. Returns the summary file's lines, the job outputs, and what the job printed. */
  async function runWith(job: (typeof JOBS)[number], host: FakeHost, summary = true): Promise<{ summary: string[]; outputs: string; printed: string[] }> {
    const dir = mkdtempSync(join(tmpdir(), "cli-summary-"));
    const summaryFile = join(dir, "summary.md");
    const outputFile = join(dir, "output");
    const env = { OUT_DIR: join(dir, "out"), GITHUB_OUTPUT: outputFile, ...(summary ? { GITHUB_STEP_SUMMARY: summaryFile } : {}) };
    const printed: string[] = [];
    const log = mock.method(console, "log", (...args: unknown[]) => void printed.push(args.join(" ")));
    try {
      await runJob(job, createIo(MANIFEST[job], env), { host, config: fixtureConfig });
    } finally {
      log.mock.restore();
    }
    const lines = (file: string): string => (existsSync(file) ? readFileSync(file, "utf8") : "");
    return { summary: lines(summaryFile).split("\n").filter((line) => line !== ""), outputs: lines(outputFile), printed };
  }

  it("declares GITHUB_STEP_SUMMARY as an optional runner variable in both jobs", () => {
    for (const job of JOBS) assert.deepEqual(MANIFEST[job].runner["GITHUB_STEP_SUMMARY"], { required: false });
  });

  for (const job of JOBS) {
    it(`${job} writes one line for each skipped Waiting issue, with its open Blockers`, async () => {
      const host = new FakeHost();
      const first = queued(host, "First");
      const second = queued(host, "Second");
      const firstBlockers = [await blockerOf(host, first), await blockerOf(host, first)];
      const secondBlockers = [await blockerOf(host, second)];
      const result = await runWith(job, host);
      assert.equal(result.summary.length, 2);
      for (const [line, issue, blockers] of [
        [result.summary[0], first, firstBlockers],
        [result.summary[1], second, secondBlockers],
      ] as const) {
        assert.ok(line?.includes(`#${issue}`), String(line));
        for (const blocker of blockers) assert.ok(line?.includes(`#${blocker}`), String(line));
      }
    });

    it(`${job} says that the issue waits for every open Blocker, not for one of them`, async () => {
      const host = new FakeHost();
      const waiting = queued(host, "Waits");
      const [first, second, third] = [await blockerOf(host, waiting), await blockerOf(host, waiting), await blockerOf(host, waiting)];
      assert.deepEqual((await runWith(job, host)).summary, [`- Skipped #${waiting}: it waits for #${first}, #${second} and #${third}.`]);
    });

    it(`${job} leaves the summary empty when no issue is skipped`, async () => {
      const host = new FakeHost();
      queued(host, "Free");
      assert.deepEqual((await runWith(job, host)).summary, []);
    });

    it(`${job} names the Parent on the line of a Waiting Story`, async () => {
      const host = new FakeHost();
      const parent = host.addIssue({ title: "Parent", body: `${specBaseMarker("abc1234")}\n${SPEC}` });
      const story = host.addIssue({ title: "Story", body: `${STORY_MARKER}\n${SPEC}`, labels: [LABELS.implement] });
      await host.issues.addSubIssue(parent, story);
      const blocker = await blockerOf(host, parent);
      const { summary } = await runWith(job, host);
      assert.equal(summary.length, 1);
      assert.ok(summary[0]?.includes(`#${story}`));
      assert.ok(summary[0]?.includes(`#${blocker}`));
      assert.ok(summary[0]?.includes(`#${parent}`), String(summary[0]));
    });

    it(`${job} writes a Blocker in another repository as owner/name#12`, async () => {
      const host = new FakeHost();
      const waiting = queued(host, "Waits");
      const original = host.issues.blockedBy.bind(host.issues);
      host.issues.blockedBy = async (number: number) => (await original(number)).map((blocker) => ("repository" in blocker ? { ...blocker, repository: "other/place", number: 12 } : blocker));
      await blockerOf(host, waiting);
      const { summary } = await runWith(job, host);
      assert.equal(summary.length, 1);
      assert.ok(summary[0]?.includes("other/place#12"), String(summary[0]));
      assert.ok(!/(^|[^\w/])#12\b/.test(summary[0] ?? ""), String(summary[0]));
    });

    it(`${job} prints the lines to the console and doesn't fail without GITHUB_STEP_SUMMARY`, async () => {
      const host = new FakeHost();
      const waiting = queued(host, "Waits");
      const blocker = await blockerOf(host, waiting);
      const { printed } = await runWith(job, host, false);
      const line = printed.find((text) => text.includes(`#${waiting}`));
      assert.ok(line?.includes(`#${blocker}`), printed.join("\n"));
    });

    it(`${job} changes no label, comment, or link of a Waiting issue`, async () => {
      const host = new FakeHost();
      const waiting = queued(host, "Waits");
      await blockerOf(host, waiting);
      const snapshot = (): string => JSON.stringify({ issue: host.issue(waiting), blockers: [...host.blockedByStore], parents: [...host.parentStore] });
      const before = snapshot();
      await runWith(job, host);
      assert.equal(snapshot(), before);
    });
  }

  it("keeps the picked and branch outputs of the claim job", async () => {
    const host = new FakeHost();
    const waiting = queued(host, "Waits");
    await blockerOf(host, waiting);
    assert.equal((await runWith("implement:claim", host)).outputs, "picked=\nbranch=\n");
    const free = queued(host, "Free");
    assert.equal((await runWith("implement:claim", host)).outputs, `picked=${free}\nbranch=${branchFor(free)}\n`);
  });

  it("keeps the queued output of the next job as the count", async () => {
    const host = new FakeHost();
    const waiting = queued(host, "Waits");
    await blockerOf(host, waiting);
    assert.equal((await runWith("implement:next", host)).outputs, "queued=0\n");
    queued(host, "Free");
    assert.equal((await runWith("implement:next", host)).outputs, "queued=1\n");
  });
});
