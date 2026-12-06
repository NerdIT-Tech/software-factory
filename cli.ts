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
import { createRequire } from "node:module";
import { join } from "node:path";
import { addressAgent, addressPrepare, addressPublish, ADDRESS_REF, type AddressInput } from "./address-review/jobs.ts";
import { closeout } from "./closeout/jobs.ts";
import { implementAgent, implementClaim, implementNext, implementPublish, implementRecover, type RunResult } from "./implement/jobs.ts";
import { reviewAgent, reviewPrepare, reviewPublish, type PrInfo } from "./pr-review/jobs.ts";
import { ReviewSchema } from "./pr-review/review-output.ts";
import { requireEnv, setOutput } from "./shared/env.ts";
import { AGENT_CREDENTIAL, AGENT_ENVIRONMENT, PUSH_ENVIRONMENT } from "./shared/role.ts";
import type { Violation } from "./shared/workflow-rules.ts";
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
type Credential = "none" | "default" | "agent" | "push";
type Access = "read" | "write";
type Source = "job" | "step" | "agent" | "other-run";

interface EnvDecl {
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

type Manifest = Readonly<Record<string, JobDef>>;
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

const CREDENTIAL_VARIABLES: Readonly<Record<Credential, readonly string[]>> = {
  none: [],
  default: ["GH_TOKEN"],
  agent: [AGENT_CREDENTIAL],
  push: ["GH_TOKEN", "APP_TOKEN"],
};
const CREDENTIAL_ENVIRONMENT: Readonly<Record<Credential, string | undefined>> = {
  none: undefined,
  default: undefined,
  agent: AGENT_ENVIRONMENT,
  push: PUSH_ENVIRONMENT,
};

const effectiveEnv = (def: JobDef): Readonly<Record<string, EnvDecl>> => ({ ...SHARED_ENV, ...def.env });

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
  const file = (name: string, readable: boolean): string => {
    declared("the file", name, readable ? name in def.reads : name in def.writes);
    return join(dir(), name);
  };
  const anyFile = (name: string): string => {
    declared("the file", name, name in def.reads || name in def.writes);
    return join(dir(), name);
  };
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
    exists: (name) => existsSync(file(name, true)),
    readJson: <T>(name: string) => JSON.parse(readFileSync(file(name, true), "utf8")) as T,
    readText: (name) => readFileSync(file(name, true), "utf8"),
    writeJson: (name, value) => writeFileSync(file(name, false), JSON.stringify(value, null, 2)),
    writeText: (name, value) => writeFileSync(file(name, false), value),
  };
}

type Def<K extends JobName> = (typeof MANIFEST)[K];

const int = (value: string): number => Number(value);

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
    const result = await specFetch(host, { issueNumber: int(io.env("ISSUE_NUMBER")) });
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
    await specBlocked(host, { issueNumber: int(io.env("ISSUE_NUMBER")), runUrl: io.env("RUN_URL") });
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
    await implementRecover(host, { issueNumber: int(io.env("ISSUE_NUMBER")), runUrl: io.env("RUN_URL") });
  },

  async "implement:next"(io, { host, config }) {
    io.setOutput("queued", String(await implementNext(host, config)));
  },

  async "review:prepare"(io, { host, config }) {
    // Without the slug, the factory's own pull requests look like another bot's and go unreviewed.
    io.env("FACTORY_APP_SLUG");
    const result = await reviewPrepare(host, config, { prNumber: int(io.env("PR_NUMBER")) });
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
    const result = await addressPrepare(host, config, { prNumber: int(io.env("PR_NUMBER")), artifact });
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
    console.log(await closeout(host, { prNumber: int(io.env("PR_NUMBER")), branch: io.env("PR_BRANCH"), merged: io.env("PR_MERGED") === "true" }));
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

// ---------------------------------------------------------------------------
// The workflow check: compares a workflow file with the manifest.
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const asRecord = (value: unknown): Json => (isRecord(value) ? value : {});
const stringMap = (value: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(asRecord(value)).map(([key, item]) => [key, String(item)]));

const requireModule = createRequire(import.meta.url);
// `yaml` is a dev dependency, so load it only when a test runs the check.
const parseYaml = (text: string): unknown => (requireModule("yaml") as { parse(text: string): unknown }).parse(text);

const globToRegExp = (glob: string): RegExp => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);

interface Upload {
  readonly name: string;
  readonly files: ReadonlySet<string>;
}

/** What a workflow check reads and reports to. One value per workflow file. */
interface Workflow {
  readonly document: Json;
  readonly jobs: Json;
  readonly manifest: Manifest;
  stepsOf(job: string): Json[];
  /** Returns the factory job that a step runs, if it runs one. */
  factoryOf(step: Json): string | undefined;
  report(job: string, factory: string | undefined, message: string): void;
}

interface FactoryStep {
  readonly step: Json;
  readonly name: string;
}

const firstFactoryIn = (w: Workflow, job: string): string | undefined => w.stepsOf(job).map(w.factoryOf).find((name) => name !== undefined);

/** Checks that the workflow sets OUT_DIR to one value. Returns that value. */
function checkOutDir(w: Workflow): string | undefined {
  const setters = new Map<string, Set<string>>();
  const note = (value: string | undefined, job: string): void => {
    if (value !== undefined) setters.set(value, (setters.get(value) ?? new Set()).add(job));
  };
  note(stringMap(w.document["env"])["OUT_DIR"], "workflow");
  for (const job of Object.keys(w.jobs)) {
    note(stringMap(asRecord(w.jobs[job])["env"])["OUT_DIR"], job);
    for (const step of w.stepsOf(job)) note(stringMap(step["env"])["OUT_DIR"], job);
  }
  const values = [...setters.keys()];
  if (values.length > 1) {
    // One violation, which names the first workflow job that sets a value and lists the others in the message.
    const names = [...new Set([...setters.values()].flatMap((set) => [...set]))];
    const job = names.find((name) => name !== "workflow") ?? "workflow";
    const factory = names.map((name) => firstFactoryIn(w, name)).find((name) => name !== undefined);
    w.report(job, factory, `OUT_DIR has more than one value: ${values.join(", ")}; set in ${names.join(", ")}`);
  }
  return values[0];
}

/** Checks that every uploaded file is one that a factory job in the workflow declares. Returns what each workflow job uploads. */
function checkUploads(w: Workflow, outDir: string | undefined): Map<string, Upload[]> {
  const declared = new Set<string>();
  for (const job of Object.keys(w.jobs)) {
    for (const step of w.stepsOf(job)) {
      const def = w.manifest[w.factoryOf(step) ?? ""];
      if (def !== undefined) for (const name of [...Object.keys(def.reads), ...Object.keys(def.writes)]) declared.add(name);
    }
  }
  const uploads = new Map<string, Upload[]>();
  for (const job of Object.keys(w.jobs)) {
    const list: Upload[] = [];
    for (const step of w.stepsOf(job)) {
      if (!String(step["uses"] ?? "").startsWith("actions/upload-artifact")) continue;
      const withBlock = asRecord(step["with"]);
      const files = new Set<string>();
      for (const line of String(withBlock["path"] ?? "").split("\n").map((entry) => entry.trim()).filter(Boolean)) {
        if (outDir === undefined || !line.startsWith(`${outDir}/`)) continue;
        const name = line.slice(outDir.length + 1);
        files.add(name);
        if (!declared.has(name)) w.report(job, firstFactoryIn(w, job), `uploads ${name}, which no factory job in this workflow declares`);
      }
      list.push({ name: String(withBlock["name"] ?? "artifact"), files });
    }
    uploads.set(job, list);
  }
  return uploads;
}

/** Returns the names of the workflow jobs that `job` waits for, directly or through others. */
function upstreamOf(w: Workflow, job: string): Set<string> {
  const needsOf = (name: string): string[] => {
    const needs = asRecord(w.jobs[name])["needs"];
    return typeof needs === "string" ? [needs] : Array.isArray(needs) ? needs.map(String) : [];
  };
  const seen = new Set<string>();
  const queue = needsOf(job);
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    queue.push(...needsOf(next));
  }
  return seen;
}

/** Returns the files that a job's download steps take from the uploads of earlier jobs. */
function downloadedBy(w: Workflow, job: string, uploads: Map<string, Upload[]>): Set<string> {
  const available = new Set<string>();
  const upstream = upstreamOf(w, job);
  for (const step of w.stepsOf(job)) {
    if (!String(step["uses"] ?? "").startsWith("actions/download-artifact")) continue;
    const withBlock = asRecord(step["with"]);
    const matches = (artifact: string): boolean =>
      typeof withBlock["name"] === "string" ? withBlock["name"] === artifact : typeof withBlock["pattern"] === "string" && globToRegExp(withBlock["pattern"]).test(artifact);
    for (const earlier of upstream) {
      for (const upload of uploads.get(earlier) ?? []) if (matches(upload.name)) for (const name of upload.files) available.add(name);
    }
  }
  return available;
}

/** Checks the variables that one step passes: declared names, required inputs, and the credential. */
function checkInputs(w: Workflow, job: string, jobValue: Json, { step, name }: FactoryStep): void {
  const def = w.manifest[name] as JobDef;
  const stepEnv = stringMap(step["env"]);
  const merged = { ...stringMap(w.document["env"]), ...stringMap(jobValue["env"]), ...stepEnv };
  const env = effectiveEnv(def);
  const credentialVariables = CREDENTIAL_VARIABLES[def.credential];
  for (const variable of Object.keys(stepEnv)) {
    if (!(variable in env) && !credentialVariables.includes(variable)) w.report(job, name, `passes ${variable}, which the job doesn't declare`);
  }
  for (const [variable, decl] of Object.entries(env)) {
    if (decl.required && !(variable in merged)) w.report(job, name, `leaves out the required input ${variable}`);
  }
  for (const variable of credentialVariables) {
    if (!(variable in merged)) w.report(job, name, `leaves out ${variable}, the variable for its ${def.credential} credential`);
  }
}

/** Checks that every file a step needs comes from an earlier step in the job or a download step. */
function checkFiles(w: Workflow, job: string, steps: FactoryStep[], available: Set<string>): void {
  const written = new Set<string>();
  for (const { name } of steps) {
    const def = w.manifest[name] as JobDef;
    const missing = Object.entries(def.reads)
      .filter(([fileName, decl]) => !decl.optional && decl.source === "job" && !written.has(fileName) && !available.has(fileName))
      .map(([fileName]) => fileName);
    if (missing.length > 0) {
      w.report(job, name, `needs ${missing.join(", ")}, which no download step in this workflow job takes from an earlier job's upload`);
    }
    for (const fileName of Object.keys(def.writes)) written.add(fileName);
  }
}

/** Returns the factory job that each step id of a workflow job runs. */
function factoryStepIds(w: Workflow, job: string): Map<string, string> {
  const ids = new Map<string, string>();
  for (const step of w.stepsOf(job)) {
    const name = w.factoryOf(step);
    if (name !== undefined && w.manifest[name] !== undefined && typeof step["id"] === "string") ids.set(step["id"], name);
  }
  return ids;
}

/** Reports a reference to an output that the factory job doesn't declare, once per output. */
function checkReference(w: Workflow, job: string, factory: string, output: string, seen: Set<string>): void {
  const key = `${factory}.${output}`;
  if ((w.manifest[factory] as JobDef).outputs.includes(output) || seen.has(key)) return;
  seen.add(key);
  w.report(job, factory, `uses the output ${output}, which the job doesn't declare`);
}

/**
 * Checks that every `steps.<id>.outputs.<name>` and `needs.<job>.outputs.<name>`
 * reference names an output that the factory job declares. A `needs` reference
 * follows the earlier workflow job's `outputs:` mapping to the step that sets it.
 */
function checkOutputs(w: Workflow, job: string, jobValue: Json): void {
  const text = JSON.stringify(jobValue);
  const own = factoryStepIds(w, job);
  const seen = new Set<string>();
  for (const match of text.matchAll(/steps\.([\w-]+)\.outputs\.([\w-]+)/g)) {
    const factory = own.get(match[1] as string);
    if (factory !== undefined) checkReference(w, job, factory, match[2] as string, seen);
  }
  for (const match of text.matchAll(/needs\.([\w-]+)\.outputs\.([\w-]+)/g)) {
    const mapped = asRecord(asRecord(w.jobs[match[1] as string])["outputs"])[match[2] as string];
    if (typeof mapped !== "string") continue;
    const upstream = factoryStepIds(w, match[1] as string);
    for (const inner of mapped.matchAll(/steps\.([\w-]+)\.outputs\.([\w-]+)/g)) {
      const factory = upstream.get(inner[1] as string);
      if (factory !== undefined) checkReference(w, job, factory, inner[2] as string, seen);
    }
  }
}

/** Checks that the workflow job's permissions are the union of what its factory jobs declare. */
function checkPermissions(w: Workflow, job: string, jobValue: Json, names: string[]): void {
  const expected: Record<string, Access> = {};
  for (const name of names) {
    for (const [scope, level] of Object.entries((w.manifest[name] as JobDef).permissions)) if (expected[scope] !== "write") expected[scope] = level;
  }
  const actual = stringMap(jobValue["permissions"]);
  for (const scope of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    if (expected[scope] !== actual[scope]) {
      const source = names.find((name) => (w.manifest[name] as JobDef).permissions[scope] === expected[scope]);
      w.report(job, source ?? names[0], `permission ${scope} is ${actual[scope] ?? "unset"}, but its jobs declare ${expected[scope] ?? "none"}`);
    }
  }
}

/** Checks that the workflow job's environment follows from the credentials of its factory jobs. */
function checkEnvironment(w: Workflow, job: string, jobValue: Json, names: string[]): void {
  const environmentOf = (name: string): string | undefined => CREDENTIAL_ENVIRONMENT[(w.manifest[name] as JobDef).credential];
  const environments = new Set(names.map(environmentOf).filter((value): value is string => value !== undefined));
  if (environments.size > 1) w.report(job, names[0], `holds credentials that need different environments: ${[...environments].join(", ")}`);
  const wanted = [...environments][0];
  const environment = jobValue["environment"];
  if ((typeof environment === "string" ? environment : undefined) !== wanted) {
    w.report(job, names.find((name) => environmentOf(name) === wanted) ?? names[0], `environment is ${String(environment ?? "unset")}, but its credentials need ${wanted ?? "none"}`);
  }
}

/**
 * Returns the violations in one workflow file's text: every place where a step
 * that runs a factory job disagrees with the manifest. Each violation names the
 * file, the workflow job, the factory job, and the mismatched name.
 */
export function checkWorkflow(file: string, source: string, manifest: Manifest = MANIFEST): Violation[] {
  const document = asRecord(parseYaml(source));
  const jobs = asRecord(document["jobs"]);
  const violations: Violation[] = [];
  const w: Workflow = {
    document,
    jobs,
    manifest,
    stepsOf: (job) => (Array.isArray(asRecord(jobs[job])["steps"]) ? (asRecord(jobs[job])["steps"] as unknown[]).map(asRecord) : []),
    factoryOf: (step) => jobsRunBy(typeof step["run"] === "string" ? step["run"] : "")[0],
    report(job, factory, message) {
      violations.push({ file, job, message: factory === undefined ? message : `factory job ${factory}: ${message}` });
    },
  };

  const uploads = checkUploads(w, checkOutDir(w));
  for (const job of Object.keys(jobs)) {
    const jobValue = asRecord(jobs[job]);
    const factorySteps = w.stepsOf(job).flatMap((step) => {
      const name = w.factoryOf(step);
      return name === undefined ? [] : [{ step, name }];
    });
    for (const { name } of factorySteps) if (manifest[name] === undefined) w.report(job, name, `the manifest doesn't declare job ${name}`);
    const known = factorySteps.filter(({ name }) => manifest[name] !== undefined);

    for (const step of known) checkInputs(w, job, jobValue, step);
    checkFiles(w, job, known, downloadedBy(w, job, uploads));
    checkOutputs(w, job, jobValue);
    if (known.length === 0) continue;
    const names = [...new Set(known.map(({ name }) => name))];
    checkPermissions(w, job, jobValue, names);
    checkEnvironment(w, job, jobValue, names);
  }
  return violations;
}
