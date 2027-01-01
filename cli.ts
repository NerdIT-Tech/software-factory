// The factory's command-line dispatch, shared by `tsx run.ts <job>`
// and the `software-factory <job>` command. Both entry points call `main`, so
// they run the same jobs from one table.
//
// A job loads the repository config from .factory/config.ts in the working
// directory, builds the real host with the credentials the job holds, reads
// its inputs from environment variables and artifact files, runs, and writes
// its outputs. Every job declares its interface once, in MANIFEST, and reads
// and writes only through that declaration. Jobs hand results to later jobs
// only through files in OUT_DIR, which the workflow uploads.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addressAgent, addressPrepare, addressPublish, ADDRESS_REF, type AddressInput } from "./address-review/jobs.ts";
import { compareShadow } from "./closeout/compare.ts";
import { closeout } from "./closeout/jobs.ts";
import { implementAgent, implementClaim, implementNext, implementPublish, implementRecover, type ClaimedIssue, type RunResult } from "./implement/jobs.ts";
import type { WaitingIssue } from "./implement/queue.ts";
import { settleParents } from "./implement/settle.ts";
import { reviewAgent, reviewPrepare, reviewPublish, type PrInfo } from "./pr-review/jobs.ts";
import { ReviewSchema } from "./pr-review/review-output.ts";
import { appendSummary, requireEnv, setOutput } from "./shared/env.ts";
import type { RepoConfig } from "./shared/config.ts";
import { gh, git } from "./shared/gh.ts";
import type { FactoryHost, LinkedIssue } from "./shared/host.ts";
import { AGENT_EMAIL, AGENT_NAME } from "./shared/identity.ts";
import type { Issue } from "./shared/issue.ts";
import { isFlow, startsFlow } from "./shared/lifecycle.ts";
import { effectiveEnv, jobNames, MANIFEST, SHARED_RUNNER, type Form, type JobDef } from "./shared/manifest.ts";
import { loadConfig } from "./shared/load-config.ts";
import { realHost } from "./shared/real-host.ts";
import { isInRepository } from "./shared/relationships.ts";
import { wake } from "./shared/wake.ts";
import { specAgent, specApply, specBlocked, specFetch, type SpecResult } from "./spec/jobs.ts";

type Context = { host: FactoryHost; config: RepoConfig };

type JobName = keyof typeof MANIFEST;
type Names<R extends Readonly<Record<string, { readonly required: boolean }>>, Required extends boolean> = {
  [K in keyof R & string]: R[K]["required"] extends Required ? K : never;
}[keyof R & string];

/** What a job may do: read its declared inputs and outputs and touch its declared files, and nothing else. */
export interface Io<D extends JobDef> {
  env(name: Names<D["env"], true>): string;
  optionalEnv(name: Names<D["env"], false>): string | undefined;
  runner(name: Names<D["runner"], true>): string;
  setOutput(name: D["outputs"][number], value: string): void;
  /** Appends a line to the job summary, or prints it when the runner names no summary file. */
  appendSummary(line: string): void;
  /** The directory of the files; for a job that fetches them from another run. */
  dir(): string;
  path(file: (keyof D["reads"] | keyof D["writes"]) & string): string;
  exists(file: keyof D["reads"] & string): boolean;
  readJson(file: keyof D["reads"] & string): unknown;
  readText(file: keyof D["reads"] & string): string;
  writeJson(file: keyof D["writes"] & string, value: unknown): void;
  writeText(file: keyof D["writes"] & string, value: string): void;
}


const listOf = (values: readonly string[], word: "and" | "or"): string =>
  values.length < 2 ? (values[0] ?? "") : `${values.slice(0, -1).join(", ")} ${word} ${values.at(-1) ?? ""}`;

function checkForm(name: string, value: string, form: Form): void {
  if (form === "positive-integer") {
    const number = Number(value);
    if (!Number.isInteger(number) || number <= 0) throw new Error(`${name} must be a positive integer`);
  } else if (form === "run-id") {
    if (!/^\d+$/.test(value)) throw new Error(`${name} must be a run id`);
  } else if (typeof form === "object" && !form.oneOf.includes(value)) {
    throw new Error(`${name} must be ${listOf(form.oneOf, "or")}, not "${value}"`);
  }
}

/** Checks every declared input, in declaration order, before the job calls GitHub. */
function validateInputs(def: JobDef, env: NodeJS.ProcessEnv): void {
  const runner: Readonly<Record<string, { readonly required: boolean }>> = { ...SHARED_RUNNER, ...def.runner };
  for (const [name, decl] of Object.entries(runner)) {
    if (decl.required) requireEnv(name, env);
  }
  for (const [name, decl] of Object.entries(effectiveEnv(def))) {
    const value = env[name];
    if (decl.required) requireEnv(name, env);
    if (value !== undefined && value !== "") checkForm(name, value, decl.form);
  }
}

export function createIo(def: JobDef, env: NodeJS.ProcessEnv): Io<JobDef> {
  const declared = (kind: string, name: string, ok: boolean): void => {
    if (!ok) throw new Error(`the job doesn't declare ${kind} ${name}`);
  };
  const dir = (): string => {
    declared("the environment variable", "OUT_DIR", "OUT_DIR" in def.env);
    const value = requireEnv("OUT_DIR", env);
    mkdirSync(value, { recursive: true });
    return value;
  };
  const file = (name: string, allowed: boolean): string => {
    declared("the file", name, allowed);
    return join(dir(), name);
  };
  const readable = (name: string): string => file(name, name in def.reads);
  const writable = (name: string): string => file(name, name in def.writes);
  const anyFile = (name: string): string => file(name, name in def.reads || name in def.writes);
  return {
    env(name) {
      declared("the environment variable", name, name in effectiveEnv(def));
      return requireEnv(name, env);
    },
    optionalEnv(name) {
      declared("the environment variable", name, name in effectiveEnv(def));
      return env[name];
    },
    runner(name) {
      declared("the runner variable", name, name in { ...SHARED_RUNNER, ...def.runner });
      return requireEnv(name, env);
    },
    setOutput(name, value) {
      declared("the output", name, def.outputs.includes(name));
      setOutput(name, value, env);
    },
    appendSummary(line) {
      declared("the runner variable", "GITHUB_STEP_SUMMARY", "GITHUB_STEP_SUMMARY" in def.runner);
      appendSummary(line, env);
    },
    dir,
    path: anyFile,
    exists: (name) => existsSync(readable(name)),
    readJson: (name): unknown => JSON.parse(readFileSync(readable(name), "utf8")),
    readText: (name) => readFileSync(readable(name), "utf8"),
    writeJson(name, value) {
      writeFileSync(writable(name), JSON.stringify(value, null, 2));
    },
    writeText(name, value) {
      writeFileSync(writable(name), value);
    },
  };
}

/** Names an issue by number, with its repository when it isn't this one: a bare number would link to the wrong issue. */
const refOf = (host: FactoryHost, issue: LinkedIssue): string => (isInRepository(host, issue) ? `#${issue.number}` : `${issue.repository}#${issue.number}`);

/**
 * Writes one summary line for each Waiting issue that the queue skipped. The Blockers merge a Story's own and its Parent's.
 * Each line is a list item, because Markdown can join plain lines into one paragraph.
 */
function summarizeWaiting(io: { appendSummary(line: string): void }, host: FactoryHost, waiting: readonly WaitingIssue[]): void {
  for (const entry of waiting) {
    const parent = entry.parent === undefined ? "" : ` Its Parent is ${refOf(host, entry.parent)}.`;
    io.appendSummary(`- Skipped #${entry.number}: it waits for ${listOf(entry.blockers.map((blocker) => refOf(host, blocker)), "and")}.${parent}`);
  }
}

type Def<K extends JobName> = (typeof MANIFEST)[K];

const toNumber = (value: string): number => Number(value);

/** One run function per manifest entry. The type rejects a job without an entry and an entry without a job. */
const JOBS: { [K in JobName]: (io: Io<Def<K>>, context: Context) => Promise<void> | void } = {
  gate(io) {
    const flow = io.env("FLOW");
    if (!isFlow(flow)) throw new Error(`FLOW must be spec or implement, not "${flow}"`);
    const go = startsFlow(flow, io.env("EVENT_NAME"), io.optionalEnv("EVENT_LABEL"), io.optionalEnv("EVENT_ACTION"));
    io.setOutput("go", String(go));
  },

  identity(io) {
    io.setOutput("name", AGENT_NAME);
    io.setOutput("email", AGENT_EMAIL);
  },

  async "spec:fetch"(io, { host }) {
    const result = await specFetch(host, { issueNumber: toNumber(io.env("ISSUE_NUMBER")) });
    if (result.go) {
      io.writeJson("issue.json", result.issue);
      io.writeText("related-issues.md", result.relatedIssues);
    } else console.log(`Skipping: ${result.reason}.`);
    io.setOutput("go", String(result.go));
  },

  async "spec:agent"(io, { host, config }) {
    const result = await specAgent(host, config, { issue: io.readJson("issue.json") as Issue, relatedIssues: io.readText("related-issues.md"), runDir: join(io.dir(), "run"), cwd: process.cwd() });
    io.writeJson("result.json", result);
  },

  async "spec:apply"(io, { host, config }) {
    const specBase = io.optionalEnv("SPEC_BASE");
    await specApply(host, {
      config,
      issue: io.readJson("issue.json") as Issue,
      result: io.readJson("result.json") as SpecResult,
      ...(specBase === undefined || specBase === "" ? {} : { specBase }),
    });
  },

  async "spec:blocked"(io, { host }) {
    await specBlocked(host, { issueNumber: toNumber(io.env("ISSUE_NUMBER")), runUrl: io.env("RUN_URL") });
  },

  async "implement:claim"(io, { host, config }) {
    const result = await implementClaim(host, config);
    summarizeWaiting(io, host, result.waiting);
    if (result.picked) io.writeJson("issue.json", result.issue);
    io.setOutput("picked", result.picked ? String(result.issue.number) : "");
    io.setOutput("branch", result.picked ? result.branch : "");
  },

  async "implement:agent"(io, { host, config }) {
    const result = await implementAgent(host, config, { issue: io.readJson("issue.json") as ClaimedIssue, notesFile: io.path("notes.md"), runDir: join(io.dir(), "run"), cwd: process.cwd() });
    io.writeJson("result.json", result);
    io.setOutput("commits", String(result.commits));
  },

  async "implement:publish"(io, { host, config }) {
    const issue = io.readJson("issue.json") as Issue;
    const result = io.readJson("result.json") as RunResult;
    const bundled = io.exists("branch.bundle");
    if (bundled) {
      // BRANCH is optional in the manifest because a run without a bundle never reads it.
      const branch = io.optionalEnv("BRANCH");
      if (branch === undefined || branch === "") throw new Error("the environment variable BRANCH is required");
      await git(["fetch", io.path("branch.bundle"), `+HEAD:refs/heads/${branch}`]);
    }
    const notes = io.exists("notes.md") ? io.readText("notes.md") : "";
    const runSummary = io.exists("run-summary.json") ? io.readText("run-summary.json") : undefined;
    await implementPublish(host, config, { issue, result: bundled ? result : { ...result, commits: 0 }, notes, runUrl: io.env("RUN_URL"), ...(runSummary === undefined ? {} : { runSummary }) });
  },

  async "implement:recover"(io, { host }) {
    await implementRecover(host, { issueNumber: toNumber(io.env("ISSUE_NUMBER")), runUrl: io.env("RUN_URL") });
  },

  async "implement:next"(io, { host, config }) {
    const result = await implementNext(host, config);
    summarizeWaiting(io, host, result.waiting);
    io.setOutput("queued", String(result.count));
  },

  async "review:prepare"(io, { host, config }) {
    // Without the slug, the factory's own pull requests look like another bot's and go unreviewed.
    io.env("FACTORY_APP_SLUG");
    const result = await reviewPrepare(host, config, { prNumber: toNumber(io.env("PR_NUMBER")) });
    if (!result.go) {
      console.log(`Skipping: ${result.reason}.`);
      io.setOutput("go", "false");
      return;
    }
    io.writeJson("pr.json", result.info);
    io.writeText("diff.patch", result.diff);
    io.setOutput("go", "true");
    io.setOutput("head_sha", result.info.headSha);
  },

  async "review:agent"(io, { host, config }) {
    const review = await reviewAgent(host, config, {
      info: io.readJson("pr.json") as PrInfo,
      diffFile: io.path("diff.patch"),
      headDir: io.env("HEAD_DIR"),
      outDir: io.dir(),
      runDir: join(io.dir(), "run"),
      cwd: process.cwd(),
    });
    io.writeJson("review.json", review);
  },

  async "review:publish"(io, { host, config }) {
    await reviewPublish(host, config, {
      info: io.readJson("pr.json") as PrInfo,
      review: ReviewSchema.parse(io.readJson("review.json")),
      diff: io.readText("diff.patch"),
      runId: io.runner("GITHUB_RUN_ID"),
    });
  },

  async "address:prepare"(io, { host, config }) {
    await gh(["run", "download", io.env("REVIEW_RUN"), "--name", "review-result", "--dir", io.dir()]);
    const artifact = { info: io.readJson("pr.json") as PrInfo, review: ReviewSchema.parse(io.readJson("review.json")) };
    const result = await addressPrepare(host, config, { prNumber: toNumber(io.env("PR_NUMBER")), artifact });
    if (!result.go) {
      console.log(`Not addressing: ${result.reasons.join("; ")}.`);
      io.setOutput("go", "false");
      return;
    }
    io.writeJson("address.json", result.input);
    io.setOutput("go", "true");
    io.setOutput("head_sha", result.input.headSha);
  },

  async "address:agent"(io, { host, config }) {
    const result = await addressAgent(host, config, { input: io.readJson("address.json") as AddressInput, headDir: io.env("HEAD_DIR"), runDir: join(io.dir(), "run"), cwd: process.cwd() });
    io.writeJson("address-result.json", result);
  },

  async "address:publish"(io, { host, config }) {
    const committed = io.exists("address.bundle");
    if (committed) {
      await git(["fetch", io.path("address.bundle"), `+HEAD:refs/heads/${ADDRESS_REF}`]);
    }
    await addressPublish(host, config, {
      input: io.readJson("address.json") as AddressInput,
      stdout: (io.readJson("address-result.json") as { stdout: string }).stdout,
      committed,
      runUrl: io.env("RUN_URL"),
    });
  },

  async "implement:settle"(_io, { host }) {
    console.log(await settleParents(host));
  },

  async wake(_io, { host }) {
    await wake(host, new Date());
  },

  async closeout(io, { host, config }) {
    const prNumber = toNumber(io.env("PR_NUMBER"));
    console.log(await closeout(host, { prNumber, branch: io.env("PR_BRANCH"), merged: io.env("PR_MERGED") === "true" }));
    // The comparison runs after the labels move. If it throws, a rerun skips the move and repeats only the comparison.
    console.log(await compareShadow(host, config, prNumber));
  },
};

/** Runs one job. The single cast widens the table's per-job `Io` types to the shared one, which the manifest already guarantees. */
export const runJob = async (name: JobName, io: Io<JobDef>, context: Context): Promise<void> => {
  await (JOBS[name] as unknown as (io: Io<JobDef>, context: Context) => Promise<void> | void)(io, context);
};

/** Runs the job that `argv` names, or throws an error that lists the valid jobs. Checks the name before it reads the environment. */
export async function main(argv: readonly string[]): Promise<void> {
  const name = argv[0] ?? "";
  if (!Object.hasOwn(MANIFEST, name)) {
    throw new Error(`unknown job "${name}". Jobs: ${jobNames().join(", ")}`);
  }
  const def: JobDef = MANIFEST[name as JobName];
  validateInputs(def, process.env);
  // Load the repository config from the checkout the job runs in, not from this file's location.
  const config = await loadConfig(process.cwd());
  const host = realHost({
    repository: requireEnv("GITHUB_REPOSITORY"),
    appSlug: process.env["FACTORY_APP_SLUG"] ?? "",
    dispatchRef: config.defaultBranch,
    ...(process.env["APP_TOKEN"] === undefined ? {} : { pushToken: process.env["APP_TOKEN"] }),
  });
  await runJob(name as JobName, createIo(def, process.env), { host, config });
}
