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
import { closeout } from "./closeout/jobs.ts";
import { implementAgent, implementClaim, implementNext, implementPublish, implementRecover, type RunResult } from "./implement/jobs.ts";
import { reviewAgent, reviewPrepare, reviewPublish, type PrInfo } from "./pr-review/jobs.ts";
import { ReviewSchema } from "./pr-review/review-output.ts";
import { requireEnv, setOutput } from "./shared/env.ts";
import { AGENT_CREDENTIAL, AGENT_ENVIRONMENT, PUSH_ENVIRONMENT } from "./shared/role.ts";
import type { RepoConfig } from "./shared/config.ts";
import { gh, git } from "./shared/gh.ts";
import type { FactoryHost } from "./shared/host.ts";
import { AGENT_EMAIL, AGENT_NAME } from "./shared/identity.ts";
import type { Issue } from "./shared/issue.ts";
import { isFlow, startsFlow } from "./shared/lifecycle.ts";
import { loadConfig } from "./shared/load-config.ts";
import { realHost } from "./shared/real-host.ts";
import { specAgent, specApply, specBlocked, specFetch, type SpecResult } from "./spec/jobs.ts";

type Context = { host: FactoryHost; config: RepoConfig };

// ---------------------------------------------------------------------------
// The Job manifest: each job's interface, declared once.
// ---------------------------------------------------------------------------

type Form = "text" | "positive-integer" | "run-id" | { readonly oneOf: readonly string[] };
export type Credential = "none" | "default" | "agent" | "push";
export type Access = "read" | "write";
type Source = "job" | "step" | "agent" | "other-run";

export interface EnvDecl {
  readonly required: boolean;
  readonly form: Form;
}
interface ReadDecl {
  readonly optional: boolean;
  /** Who creates the file: an earlier job (uploaded and downloaded), a workflow step, the agent, or another workflow run. */
  readonly source: Source;
}
interface WriteDecl {
  readonly optional: boolean;
}
export interface JobDef {
  /** Variables that the workflow passes. */
  readonly env: Readonly<Record<string, EnvDecl>>;
  /** Variables that the GitHub runner sets. */
  readonly runner: Readonly<Record<string, { readonly required: boolean }>>;
  readonly outputs: readonly string[];
  /** Files that the job reads from OUT_DIR. */
  readonly reads: Readonly<Record<string, ReadDecl>>;
  /** Files that the job writes to OUT_DIR. */
  readonly writes: Readonly<Record<string, WriteDecl>>;
  readonly credential: Credential;
  readonly permissions: Readonly<Record<string, Access>>;
}

const input = <const R extends boolean, const F extends Form = "text">(required: R, form?: F) => ({ required, form: (form ?? "text") as F }) as const;
const requiredInput = <const F extends Form = "text">(form?: F) => input(true, form);
const optionalInput = <const F extends Form = "text">(form?: F) => input(false, form);
const requiredFile = { optional: false, source: "job" } as const;
const optionalFileFrom = <const S extends Source>(source: S) => ({ optional: true, source }) as const;
const requiredWrite = { optional: false } as const;
const optionalWrite = { optional: true } as const;
const optionalRunnerVariable = { required: false } as const;
const requiredRunnerVariable = { required: true } as const;
const NO_REPO = { contents: "read" } as const;

/** Settings that every job shares: `main` reads them for every job. A job's own declaration wins. */
const SHARED_ENV: Readonly<Record<string, EnvDecl>> = { FACTORY_APP_SLUG: optionalInput(), APP_TOKEN: optionalInput() };
const SHARED_RUNNER: Readonly<Record<string, { readonly required: boolean }>> = { GITHUB_REPOSITORY: requiredRunnerVariable };

export const MANIFEST = {
  gate: {
    env: { FLOW: requiredInput({ oneOf: ["spec", "implement"] }), EVENT_NAME: requiredInput(), EVENT_LABEL: optionalInput() },
    runner: { GITHUB_OUTPUT: optionalRunnerVariable },
    outputs: ["go"],
    reads: {},
    writes: {},
    credential: "none",
    permissions: NO_REPO,
  },
  identity: { env: {}, runner: { GITHUB_OUTPUT: optionalRunnerVariable }, outputs: ["name", "email"], reads: {}, writes: {}, credential: "none", permissions: NO_REPO },
  "spec:fetch": {
    env: { ISSUE_NUMBER: requiredInput("positive-integer"), OUT_DIR: requiredInput() },
    runner: { GITHUB_OUTPUT: optionalRunnerVariable },
    outputs: ["go"],
    reads: {},
    writes: { "issue.json": optionalWrite },
    credential: "default",
    permissions: { contents: "read", issues: "read" },
  },
  "spec:agent": {
    env: { OUT_DIR: requiredInput() },
    runner: {},
    outputs: [],
    reads: { "issue.json": requiredFile },
    writes: { "result.json": requiredWrite },
    credential: "agent",
    permissions: NO_REPO,
  },
  "spec:apply": {
    env: { OUT_DIR: requiredInput(), SPEC_BASE: optionalInput() },
    runner: {},
    outputs: [],
    reads: { "issue.json": requiredFile, "result.json": requiredFile },
    writes: {},
    credential: "default",
    permissions: { contents: "read", issues: "write", actions: "write" },
  },
  "spec:blocked": {
    env: { ISSUE_NUMBER: requiredInput("positive-integer"), RUN_URL: requiredInput() },
    runner: {},
    outputs: [],
    reads: {},
    writes: {},
    credential: "default",
    permissions: { contents: "read", issues: "write", actions: "write" },
  },
  "implement:claim": {
    env: { OUT_DIR: requiredInput() },
    runner: { GITHUB_OUTPUT: optionalRunnerVariable },
    outputs: ["picked", "branch"],
    reads: {},
    writes: { "issue.json": optionalWrite },
    credential: "default",
    permissions: { contents: "read", issues: "write", "pull-requests": "read" },
  },
  "implement:agent": {
    env: { OUT_DIR: requiredInput() },
    runner: { GITHUB_OUTPUT: optionalRunnerVariable },
    outputs: ["commits"],
    reads: { "issue.json": requiredFile },
    writes: { "result.json": requiredWrite, "notes.md": optionalWrite },
    credential: "agent",
    permissions: NO_REPO,
  },
  "implement:publish": {
    env: { BRANCH: optionalInput(), OUT_DIR: requiredInput(), RUN_URL: requiredInput() },
    runner: {},
    outputs: [],
    reads: { "issue.json": requiredFile, "result.json": requiredFile, "branch.bundle": optionalFileFrom("step"), "notes.md": optionalFileFrom("agent") },
    writes: {},
    credential: "push",
    permissions: { contents: "read", issues: "write", "pull-requests": "read" },
  },
  "implement:recover": {
    env: { ISSUE_NUMBER: requiredInput("positive-integer"), RUN_URL: requiredInput() },
    runner: {},
    outputs: [],
    reads: {},
    writes: {},
    credential: "default",
    permissions: { contents: "read", issues: "write" },
  },
  "implement:next": {
    env: {},
    runner: { GITHUB_OUTPUT: optionalRunnerVariable },
    outputs: ["queued"],
    reads: {},
    writes: {},
    credential: "default",
    permissions: { contents: "read", issues: "read", actions: "write" },
  },
  "review:prepare": {
    env: { FACTORY_APP_SLUG: requiredInput(), PR_NUMBER: requiredInput("positive-integer"), OUT_DIR: requiredInput() },
    runner: { GITHUB_OUTPUT: optionalRunnerVariable },
    outputs: ["go", "head_sha"],
    reads: {},
    writes: { "pr.json": optionalWrite, "diff.patch": optionalWrite },
    credential: "default",
    permissions: { contents: "read", "pull-requests": "read", issues: "read", checks: "read", statuses: "read" },
  },
  "review:agent": {
    env: { HEAD_DIR: requiredInput(), OUT_DIR: requiredInput() },
    runner: {},
    outputs: [],
    reads: { "pr.json": requiredFile, "diff.patch": requiredFile },
    writes: { "review.json": requiredWrite },
    credential: "agent",
    permissions: NO_REPO,
  },
  "review:publish": {
    env: { OUT_DIR: requiredInput() },
    runner: { GITHUB_RUN_ID: requiredRunnerVariable },
    outputs: [],
    reads: { "pr.json": requiredFile, "review.json": requiredFile, "diff.patch": requiredFile },
    writes: {},
    credential: "default",
    permissions: { contents: "read", "pull-requests": "write", issues: "write", actions: "write" },
  },
  "address:prepare": {
    env: { REVIEW_RUN: requiredInput("run-id"), PR_NUMBER: requiredInput("positive-integer"), OUT_DIR: requiredInput() },
    runner: { GITHUB_OUTPUT: optionalRunnerVariable },
    outputs: ["go", "head_sha"],
    // It downloads the review artifact from another run with `gh run download`.
    reads: { "pr.json": { optional: false, source: "other-run" }, "review.json": { optional: false, source: "other-run" } },
    writes: { "address.json": optionalWrite },
    credential: "default",
    permissions: { contents: "read", "pull-requests": "read", actions: "read" },
  },
  "address:agent": {
    env: { HEAD_DIR: requiredInput(), OUT_DIR: requiredInput() },
    runner: {},
    outputs: [],
    reads: { "address.json": requiredFile },
    writes: { "address-result.json": requiredWrite },
    credential: "agent",
    permissions: NO_REPO,
  },
  "address:publish": {
    env: { RUN_URL: requiredInput(), OUT_DIR: requiredInput() },
    runner: {},
    outputs: [],
    reads: { "address.json": requiredFile, "address-result.json": requiredFile, "address.bundle": optionalFileFrom("step") },
    writes: {},
    credential: "push",
    permissions: { contents: "read", "pull-requests": "write", issues: "write" },
  },
  closeout: {
    env: { PR_NUMBER: requiredInput("positive-integer"), PR_BRANCH: requiredInput(), PR_MERGED: requiredInput() },
    runner: {},
    outputs: [],
    reads: {},
    writes: {},
    credential: "default",
    permissions: { contents: "read", issues: "write", "pull-requests": "read" },
  },
} as const satisfies Record<string, JobDef>;

export type Manifest = Readonly<Record<string, JobDef>>;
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
  /** The directory of the files; for a job that fetches them from another run. */
  dir(): string;
  path(file: (keyof D["reads"] | keyof D["writes"]) & string): string;
  exists(file: keyof D["reads"] & string): boolean;
  readJson<T>(file: keyof D["reads"] & string): T;
  readText(file: keyof D["reads"] & string): string;
  writeJson(file: keyof D["writes"] & string, value: unknown): void;
  writeText(file: keyof D["writes"] & string, value: string): void;
}

export const CREDENTIAL_VARIABLES: Readonly<Record<Credential, readonly string[]>> = {
  none: [],
  default: ["GH_TOKEN"],
  agent: [AGENT_CREDENTIAL],
  push: ["GH_TOKEN", "APP_TOKEN"],
};
export const CREDENTIAL_ENVIRONMENT: Readonly<Record<Credential, string | undefined>> = {
  none: undefined,
  default: undefined,
  agent: AGENT_ENVIRONMENT,
  push: PUSH_ENVIRONMENT,
};

export const effectiveEnv = (def: JobDef): Readonly<Record<string, EnvDecl>> => ({ ...SHARED_ENV, ...def.env });

/** Returns the names of the jobs that the manifest declares. */
export const jobNames = (): string[] => Object.keys(MANIFEST);

/** Returns the names of the factory jobs that a workflow's text runs through `run.ts`. Needs no YAML parser. */
export function jobsRunBy(source: string): string[] {
  return [...new Set([...source.matchAll(/run\.ts ([\w:-]+)/g)].map((match) => match[1] as string))];
}

/** Returns the credential that a job holds. */
export const credentialOf = (job: string): Credential | undefined => (MANIFEST as Manifest)[job]?.credential;

const listOf = (values: readonly string[]): string =>
  values.length < 2 ? (values[0] ?? "") : `${values.slice(0, -1).join(", ")} or ${values[values.length - 1]}`;

function checkForm(name: string, value: string, form: Form): void {
  if (form === "positive-integer") {
    const number = Number(value);
    if (!Number.isInteger(number) || number <= 0) throw new Error(`${name} must be a positive integer`);
  } else if (form === "run-id") {
    if (!/^\d+$/.test(value)) throw new Error(`${name} must be a run id`);
  } else if (typeof form === "object" && !form.oneOf.includes(value)) {
    throw new Error(`${name} must be ${listOf(form.oneOf)}, not "${value}"`);
  }
}

/** Checks every declared input, in declaration order, before the job calls GitHub. */
function validateInputs(def: JobDef, env: NodeJS.ProcessEnv): void {
  for (const [name, decl] of Object.entries({ ...SHARED_RUNNER, ...def.runner })) {
    if (decl.required) requireEnv(name, env);
  }
  for (const [name, decl] of Object.entries(effectiveEnv(def))) {
    const value = env[name];
    if (decl.required) requireEnv(name, env);
    if (value !== undefined && value !== "") checkForm(name, value, decl.form);
  }
}

function createIo(def: JobDef, env: NodeJS.ProcessEnv): Io<JobDef> {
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
    dir,
    path: anyFile,
    exists: (name) => existsSync(readable(name)),
    readJson: <T>(name: string) => JSON.parse(readFileSync(readable(name), "utf8")) as T,
    readText: (name) => readFileSync(readable(name), "utf8"),
    writeJson: (name, value) => writeFileSync(writable(name), JSON.stringify(value, null, 2)),
    writeText: (name, value) => writeFileSync(writable(name), value),
  };
}

type Def<K extends JobName> = (typeof MANIFEST)[K];

const toNumber = (value: string): number => Number(value);

/** One run function per manifest entry. The type rejects a job without an entry and an entry without a job. */
const JOBS: { [K in JobName]: (io: Io<Def<K>>, context: Context) => Promise<void> } = {
  async gate(io) {
    const flow = io.env("FLOW");
    if (!isFlow(flow)) throw new Error(`FLOW must be spec or implement, not "${flow}"`);
    io.setOutput("go", String(startsFlow(flow, io.env("EVENT_NAME"), io.optionalEnv("EVENT_LABEL"))));
  },

  async identity(io) {
    io.setOutput("name", AGENT_NAME);
    io.setOutput("email", AGENT_EMAIL);
  },

  async "spec:fetch"(io, { host }) {
    const result = await specFetch(host, { issueNumber: toNumber(io.env("ISSUE_NUMBER")) });
    if (result.go) io.writeJson("issue.json", result.issue);
    else console.log(`Skipping: ${result.reason}.`);
    io.setOutput("go", String(result.go));
  },

  async "spec:agent"(io, { host, config }) {
    const result = await specAgent(host, config, { issue: io.readJson<Issue>("issue.json"), cwd: process.cwd() });
    io.writeJson("result.json", result);
  },

  async "spec:apply"(io, { host }) {
    const specBase = io.optionalEnv("SPEC_BASE");
    await specApply(host, {
      issue: io.readJson<Issue>("issue.json"),
      result: io.readJson<SpecResult>("result.json"),
      ...(specBase === undefined || specBase === "" ? {} : { specBase }),
    });
  },

  async "spec:blocked"(io, { host }) {
    await specBlocked(host, { issueNumber: toNumber(io.env("ISSUE_NUMBER")), runUrl: io.env("RUN_URL") });
  },

  async "implement:claim"(io, { host, config }) {
    const result = await implementClaim(host, config);
    if (result.picked) io.writeJson("issue.json", result.issue);
    io.setOutput("picked", result.picked ? String(result.issue.number) : "");
    io.setOutput("branch", result.picked ? result.branch : "");
  },

  async "implement:agent"(io, { host, config }) {
    const result = await implementAgent(host, config, { issue: io.readJson<Issue>("issue.json"), notesFile: io.path("notes.md"), cwd: process.cwd() });
    io.writeJson("result.json", result);
    io.setOutput("commits", String(result.commits));
  },

  async "implement:publish"(io, { host, config }) {
    const issue = io.readJson<Issue>("issue.json");
    const result = io.readJson<RunResult>("result.json");
    const bundled = io.exists("branch.bundle");
    if (bundled) {
      // BRANCH is optional in the manifest because a run without a bundle never reads it.
      const branch = io.optionalEnv("BRANCH");
      if (branch === undefined || branch === "") throw new Error("the environment variable BRANCH is required");
      await git(["fetch", io.path("branch.bundle"), `+HEAD:refs/heads/${branch}`]);
    }
    const notes = io.exists("notes.md") ? io.readText("notes.md") : "";
    await implementPublish(host, config, { issue, result: bundled ? result : { ...result, commits: 0 }, notes, runUrl: io.env("RUN_URL") });
  },

  async "implement:recover"(io, { host }) {
    await implementRecover(host, { issueNumber: toNumber(io.env("ISSUE_NUMBER")), runUrl: io.env("RUN_URL") });
  },

  async "implement:next"(io, { host, config }) {
    io.setOutput("queued", String(await implementNext(host, config)));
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
      info: io.readJson<PrInfo>("pr.json"),
      diffFile: io.path("diff.patch"),
      headDir: io.env("HEAD_DIR"),
      outDir: io.dir(),
      cwd: process.cwd(),
    });
    io.writeJson("review.json", review);
  },

  async "review:publish"(io, { host, config }) {
    await reviewPublish(host, config, {
      info: io.readJson<PrInfo>("pr.json"),
      review: ReviewSchema.parse(io.readJson<unknown>("review.json")),
      diff: io.readText("diff.patch"),
      runId: io.runner("GITHUB_RUN_ID"),
    });
  },

  async "address:prepare"(io, { host, config }) {
    await gh(["run", "download", io.env("REVIEW_RUN"), "--name", "review-result", "--dir", io.dir()]);
    const artifact = { info: io.readJson<PrInfo>("pr.json"), review: ReviewSchema.parse(io.readJson<unknown>("review.json")) };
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
    const result = await addressAgent(host, config, { input: io.readJson<AddressInput>("address.json"), headDir: io.env("HEAD_DIR"), cwd: process.cwd() });
    io.writeJson("address-result.json", result);
  },

  async "address:publish"(io, { host, config }) {
    const committed = io.exists("address.bundle");
    if (committed) {
      await git(["fetch", io.path("address.bundle"), `+HEAD:refs/heads/${ADDRESS_REF}`]);
    }
    await addressPublish(host, config, {
      input: io.readJson<AddressInput>("address.json"),
      stdout: io.readJson<{ stdout: string }>("address-result.json").stdout,
      committed,
      runUrl: io.env("RUN_URL"),
    });
  },

  async closeout(io, { host }) {
    console.log(await closeout(host, { prNumber: toNumber(io.env("PR_NUMBER")), branch: io.env("PR_BRANCH"), merged: io.env("PR_MERGED") === "true" }));
  },
};

/** Runs one job. The single cast widens the table's per-job `Io` types to the shared one, which the manifest already guarantees. */
const runJob = (name: JobName, io: Io<JobDef>, context: Context): Promise<void> =>
  (JOBS[name] as unknown as (io: Io<JobDef>, context: Context) => Promise<void>)(io, context);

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
