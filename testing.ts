// Public entry point: the Test support, which is what an Adopter needs to test
// a Repository config by running the real Flows without GitHub or a model.
//
// The exported types define what is published. The door rule compares each
// export and every type that it reaches, wherever that type is declared. Those
// types include `Files`, `CheckResult`, `RepoConfig`, and `RevisionReader`,
// which other files declare. The types declared here are written out, not
// derived from an internal type, because a derived type would publish the
// internal type too.
//
// `FakeHost` in test/fake-host.ts implements the published `FakeHost`, so an
// incompatible change to a published member doesn't compile.

import { ADDRESS_REF } from "./address-review/jobs.ts";
import { countRounds, nextRoundTrailer } from "./address-review/rounds.ts";
import { COMPLETE } from "./implement/outcome.ts";
import type { Review } from "./pr-review/review-output.ts";
import { branchFor } from "./shared/branch.ts";
import type { RepoConfig, RevisionReader } from "./shared/config.ts";
import type { CheckResult } from "./shared/host.ts";
import { numberInRunName } from "./shared/run-name.ts";
import { FakeHost as InternalFakeHost, type Files } from "./test/fake-host.ts";
import * as harness from "./test/harness.ts";

export { branchFor } from "./shared/branch.ts";
export { ownerRules, ownershipDrift } from "./shared/codeowners.ts";
export { LABELS } from "./shared/labels.ts";
export { stageOf } from "./shared/lifecycle.ts";
export { templatePath } from "./spec/spec-template.ts";
/** The files that a commit writes, by path. `null` deletes a file. */
export type { Files } from "./test/fake-host.ts";

// ----- The fake host --------------------------------------------------------

export interface IssueRecord {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly issueType: string | undefined;
  /** The body of each comment, oldest first. */
  readonly comments: readonly string[];
}

export interface PullRequestRecord {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly author: string;
  readonly branch: string;
  readonly labels: readonly string[];
  /** The body of each comment, oldest first. */
  readonly comments: readonly string[];
  /** The reviews that the factory posted, oldest first. */
  readonly reviews: readonly { readonly body: string }[];
  /** The CI checks on the head commit. A test assigns them before it runs a review. */
  checks: CheckResult[];
}

export interface PullRequestView {
  /** Names the head commit. Pass it to `git.revision` to read the branch. */
  readonly headSha: string;
  /** The message of each commit, oldest first. */
  readonly commits: readonly string[];
}

/** One model call: the Factory role that ran and the prompt that it got. */
export interface AgentCall {
  readonly role: "specifier" | "implementer" | "reviewer" | "addresser";
  readonly prompt: string;
}

/** What a scripted run returns. A reply builder makes one. The format of a reply that you write by hand can change in any release. */
export type AgentReply = string | object;
export type AgentHandler = (request: AgentCall, host: FakeHost) => AgentReply | Promise<AgentReply>;

/**
 * An in-memory GitHub that runs scripted replies instead of a model.
 *
 * Its functions are properties, not methods, because TypeScript compares a
 * method's parameters loosely and would accept an incompatible internal change.
 */
export interface FakeHost {
  /** The files on the default branch, by path. */
  baseTree: Record<string, string>;
  /** Adds an open issue. Returns its number. */
  readonly addIssue: (input: { readonly title: string; readonly body: string; readonly labels?: readonly string[]; readonly issueType?: string | undefined }) => number;
  /** Adds an open pull request from `branch`. Returns its number. */
  readonly addPr: (input: { readonly title: string; readonly body: string; readonly branch: string; readonly author?: string }) => number;
  /** Adds a commit to a branch, and creates the branch when it doesn't exist. */
  readonly commit: (branch: string, message: string, files: Files) => void;
  /** Queues replies for a role. Each model call takes the next one. */
  readonly script: (role: AgentCall["role"], ...handlers: AgentHandler[]) => void;

  /** Returns an issue. Throws when it doesn't exist. */
  readonly issue: (number: number) => IssueRecord;
  /** Returns a pull request. Throws when it doesn't exist. */
  readonly pr: (number: number) => PullRequestRecord;
  /** Returns the open pull request from `branch`, if any. */
  readonly prForBranch: (branch: string) => PullRequestRecord | undefined;
  readonly issueStore: ReadonlyMap<number, IssueRecord>;
  readonly prStore: ReadonlyMap<number, PullRequestRecord>;
  /** The branches that the factory pushed, oldest first. */
  readonly pushes: readonly { readonly branch: string }[];
  /** Takes and returns the workflow dispatches since the last call. */
  readonly takeDispatches: () => readonly { readonly workflow: string; readonly inputs: Readonly<Record<string, string>> }[];
  /** The name of the factory's GitHub App. */
  readonly appSlug: string;
  readonly agentCalls: readonly AgentCall[];

  readonly prs: { readonly view: (number: number) => Promise<PullRequestView> };
  readonly git: { readonly revision: (ref: string) => RevisionReader };
}

export const FakeHost: new () => FakeHost = InternalFakeHost;

/** Returns the internal host behind a published one. */
function internal(host: FakeHost): InternalFakeHost {
  if (host instanceof InternalFakeHost) return host;
  throw new TypeError("the Test support works only with a host that `new FakeHost()` created");
}

// ----- Flows ----------------------------------------------------------------

/** The event that starts a Flow. `eventLabel` is the label that an `issues` event added. */
export interface FlowTrigger {
  readonly eventName: "issues" | "workflow_dispatch";
  readonly eventLabel?: string;
}

export interface IssueTrigger extends FlowTrigger {
  readonly issue: number;
}

/** Runs the spec Flow on one issue. */
export async function runSpec(host: FakeHost, config: RepoConfig, trigger: IssueTrigger): Promise<void> {
  await harness.runSpec(internal(host), config, trigger);
}

/** Runs the implement Flow, which picks the next queued issue. */
export async function runImplement(host: FakeHost, config: RepoConfig, trigger: FlowTrigger): Promise<void> {
  await harness.runImplement(internal(host), config, trigger);
}

/** Runs the review Flow on one pull request. Returns the run's id, which `runAddress` takes. */
export async function runReview(host: FakeHost, config: RepoConfig, prNumber: number): Promise<string> {
  return harness.runReview(internal(host), config, prNumber);
}

/** Runs the address Flow with the findings of one review run. */
export async function runAddress(host: FakeHost, config: RepoConfig, input: { readonly pr: number; readonly reviewRun: string }): Promise<void> {
  await harness.runAddress(internal(host), config, input);
}

// ----- Reply builders -------------------------------------------------------

/** Returns the number of the issue or pull request that the current run of `flow` works on. */
function numberInRun(host: InternalFakeHost, builder: string, flow: "implement" | "address"): number {
  const call = host.agentCalls.at(-1);
  const number = numberInRunName(flow, call?.name ?? "");
  if (number === undefined) throw new Error(`${builder} can't answer for the ${call?.role ?? "caller"}`);
  return number;
}

export interface SpecifierSpec {
  /** The Spec in Markdown, with the headings of its Spec template. */
  readonly text: string;
  /** The Issue type that the specifier picks. Only the first Spec can have one. */
  readonly issueType?: string;
}

/**
 * Builds a specifier's reply that holds one or more Specs, one for each scope.
 *
 * If the reply runs for another role, the run fails. `runReview` throws. Every
 * other Flow reports the failure in a comment on the issue or the pull request,
 * and doesn't throw.
 */
export function specifierReply(...specs: readonly [SpecifierSpec, ...SpecifierSpec[]]): AgentHandler {
  const blocks = specs.map(({ text, issueType }) => {
    if (issueType !== undefined && /[">]/.test(issueType)) throw new Error(`an issueType can't contain a double quotation mark or ">": ${issueType}`);
    return `<spec${issueType === undefined ? "" : ` type="${issueType}"`}>\n${text}\n</spec>`;
  });
  return () => `<specs>\n${blocks.join("\n")}\n</specs>`;
}

export interface CommitInput {
  /** The files that the run's commit writes. */
  readonly files: Files;
  /** The commit message. It has a default. */
  readonly message?: string;
}

/**
 * Builds an implementer's reply that commits `files` for the claimed issue and finishes.
 *
 * If the reply runs for another role, the run fails. `runReview` throws. Every
 * other Flow reports the failure in a comment on the issue or the pull request,
 * and doesn't throw.
 */
export function implementerReply(input: CommitInput): AgentHandler {
  const { files, message = "feat: build it" } = input;
  return (_request, host) => {
    const fake = internal(host);
    fake.commit(branchFor(numberInRun(fake, "implementerReply", "implement")), message, files);
    return COMPLETE;
  };
}

export interface ReviewerFinding {
  readonly file: string;
  readonly line: number;
  /** The addresser fixes a `must` or a `should`, and leaves a `nit` for a person. */
  readonly severity: "must" | "should" | "nit";
  readonly body: string;
  /** The documented standard that the finding cites. */
  readonly rule: string;
}

export interface ReviewerVerdict {
  /** The review's summary. It has a default. */
  readonly summary?: string;
  /** Why the change is a one-way Door. Leave it out to answer two-way. */
  readonly oneWay?: string;
  /** The problems found, or none. */
  readonly findings?: readonly ReviewerFinding[];
}

/**
 * Builds a reviewer's reply. Without `verdict`, it finds no problems and a two-way Door.
 *
 * If the reply runs for another role, the run fails. The Flow reports the
 * failure in a comment on the issue or the pull request, and doesn't throw.
 */
export function reviewerReply(verdict: ReviewerVerdict = {}): AgentHandler {
  const { summary = "Reviewed.", oneWay, findings = [] } = verdict;
  const review: Review = {
    summary,
    door: oneWay === undefined ? { kind: "two-way", reason: "" } : { kind: "one-way", reason: oneWay },
    standards: [...findings],
    spec: [],
    specSource: "none",
  };
  return () => review;
}

/**
 * Builds an addresser's reply that commits `files` as this round's fix and finishes.
 *
 * If the reply runs for another role, the run fails. `runReview` throws. Every
 * other Flow reports the failure in a comment on the issue or the pull request,
 * and doesn't throw.
 */
export function addresserReply(input: CommitInput): AgentHandler {
  const { files, message = "fix: address the review" } = input;
  return async (_request, host) => {
    const fake = internal(host);
    const { commits } = await fake.prs.view(numberInRun(fake, "addresserReply", "address"));
    const trailer = nextRoundTrailer(countRounds(commits));
    if (trailer === undefined) throw new Error("the pull request has no address rounds left");
    fake.commit(ADDRESS_REF, `${message}\n\n${trailer}`, files);
    return COMPLETE;
  };
}
