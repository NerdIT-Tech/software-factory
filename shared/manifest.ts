// The Job manifest: each job's interface, declared once. `cli.ts` runs the
// jobs from it, and the workflow check in `workflow-rules.ts` compares
// workflow files with it.

import { AGENT_CREDENTIAL, AGENT_ENVIRONMENT, PUSH_ENVIRONMENT } from "./role.ts";

export type Form = "text" | "positive-integer" | "run-id" | { readonly oneOf: readonly string[] };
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
// The declarations keep the literal entries, so a new shared variable shows in the published surface (R-FACTORY-002).
export const SHARED_ENV = { FACTORY_APP_SLUG: optionalInput(), APP_TOKEN: optionalInput() } as const satisfies Readonly<Record<string, EnvDecl>>;
export const SHARED_RUNNER = { GITHUB_REPOSITORY: requiredRunnerVariable } as const satisfies Readonly<Record<string, { readonly required: boolean }>>;

export const MANIFEST = {
  gate: {
    env: { FLOW: requiredInput({ oneOf: ["spec", "implement"] }), EVENT_NAME: requiredInput(), EVENT_LABEL: optionalInput(), EVENT_ACTION: optionalInput() },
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
    writes: { "issue.json": optionalWrite, "related-issues.md": optionalWrite },
    credential: "default",
    permissions: { contents: "read", issues: "write" },
  },
  "spec:agent": {
    env: { OUT_DIR: requiredInput() },
    runner: {},
    outputs: [],
    reads: { "issue.json": requiredFile, "related-issues.md": requiredFile },
    writes: { "result.json": requiredWrite, "run/run-summary.json": optionalWrite },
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
    runner: { GITHUB_OUTPUT: optionalRunnerVariable, GITHUB_STEP_SUMMARY: optionalRunnerVariable },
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
    writes: { "result.json": requiredWrite, "notes.md": optionalWrite, "run/run-summary.json": optionalWrite },
    credential: "agent",
    permissions: NO_REPO,
  },
  "implement:publish": {
    env: { BRANCH: optionalInput(), OUT_DIR: requiredInput(), RUN_URL: requiredInput() },
    runner: {},
    outputs: [],
    reads: { "issue.json": requiredFile, "result.json": requiredFile, "branch.bundle": optionalFileFrom("step"), "notes.md": optionalFileFrom("agent"), "run-summary.json": optionalFileFrom("agent") },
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
    runner: { GITHUB_OUTPUT: optionalRunnerVariable, GITHUB_STEP_SUMMARY: optionalRunnerVariable },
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
    writes: { "review.json": requiredWrite, "run/run-summary.json": optionalWrite },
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
    writes: { "address-result.json": requiredWrite, "run/run-summary.json": optionalWrite },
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
  "implement:settle": {
    env: {},
    runner: {},
    outputs: [],
    reads: {},
    writes: {},
    credential: "default",
    permissions: { contents: "read", issues: "write" },
  },
  wake: {
    env: {},
    runner: {},
    outputs: [],
    reads: {},
    writes: {},
    credential: "default",
    permissions: { contents: "read", issues: "write", actions: "write" },
  },
  closeout: {
    env: { PR_NUMBER: requiredInput("positive-integer"), PR_BRANCH: requiredInput(), PR_MERGED: requiredInput() },
    runner: {},
    outputs: [],
    reads: {},
    writes: {},
    credential: "default",
    permissions: { contents: "read", issues: "write", "pull-requests": "write" },
  },
} as const satisfies Record<string, JobDef>;

export type Manifest = Readonly<Record<string, JobDef>>;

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
