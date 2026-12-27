// The implement flow's jobs. factory-implement.yml runs one issue at a time:
//
//   claim    default token, no model: pick the next issue, preflight it, mark it picked
//   agent    agent credential, edit access in a token-free checkout: build it
//   publish  push credential, no model: check the diff, push, open the pull request
//   recover  default token, no model: the agent job itself died
//   next     default token, no model: dispatch another run while issues are queued
//
// A failed run retries once (the next job dispatches it), then blocks the issue. A usage limit parks the issue instead and spends no attempt.

import { join } from "node:path";
import { branchFor } from "../shared/branch.ts";
import type { RepoConfig } from "../shared/config.ts";
import type { FactoryHost } from "../shared/host.ts";
import { AGENT_EMAIL } from "../shared/identity.ts";
import { applyEvent, implementContext, type Issue } from "../shared/issue.ts";
import { LABELS } from "../shared/labels.ts";
import type { RelationshipState } from "../shared/relationships.ts";
import { contractRequiredSkills, loadPrompt, repoValues } from "../shared/prompt.ts";
import { runName } from "../shared/run-name.ts";
import type { RunSummary } from "../shared/run-summary.ts";
import { agentRequest } from "../shared/runner.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";
import { approvalOf, type Approval } from "./approval.ts";
import { guardChanges } from "./guard.ts";
import { ALL_SIGNALS, describeOutcome, eventFor, judge } from "./outcome.ts";
import { commitTypeFor, prBody, prTitle } from "./pr-body.ts";
import { claimQueue, type WaitingIssue } from "./queue.ts";
import { refusalFor } from "./refuse.ts";

/** The claimed issue. `context` is the text of the implementer's `issue.md`. */
export interface ClaimedIssue extends Issue {
  readonly context: string;
}

export type ClaimResult =
  | { readonly picked: false; readonly waiting: readonly WaitingIssue[] }
  | { readonly picked: true; readonly issue: ClaimedIssue; readonly branch: string; readonly waiting: readonly WaitingIssue[] };

export interface RunResult {
  readonly commits: number;
  /** The tail of the agent's output, which holds its signal and reason. */
  readonly stdout: string;
}

const MAX_STDOUT = 20_000;

/** The claim job: picks the next issue, refuses one that isn't safe to start, builds its context, and marks it picked. */
export async function implementClaim(host: FactoryHost, config: RepoConfig): Promise<ClaimResult> {
  const queue = await claimQueue(host, await host.issues.list(LABELS.implement), config.priorityLabels);
  const { waiting } = queue;
  const first = queue.actionable[0];
  if (first === undefined) {
    return { picked: false, waiting };
  }
  const { issue } = first;
  const branch = branchFor(issue.number);
  // Read every text that the build uses before the edit history, so an edit after this read either blocks the
  // issue or doesn't reach the build. The agent job can't read it, because it holds no GitHub token. A failed
  // read throws before any label changes.
  const context = await implementContext(host, issue);
  const approval = await readApproval(host, issue.number, first.state);
  const refusal = refusalFor(
    {
      relationship: first.state,
      body: issue.body,
      issueType: issue.issueType,
      hasOpenPr: (await host.prs.openForBranch(branch)).length > 0,
      branchAuthorEmails: await host.git.branchAuthorEmails(config.defaultBranch, branch),
      agentEmail: AGENT_EMAIL,
      approval,
    },
    config,
  );
  if (refusal !== undefined) {
    await applyEvent(host, issue.number, "stopped");
    await host.issues.comment(issue.number, `The implementer didn't start (${refusal.reason}). ${refusal.detail}`);
    return { picked: false, waiting };
  }
  await applyEvent(host, issue.number, "picked");
  return { picked: true, issue: { ...issue, context }, branch, waiting };
}

/**
 * Reads the edit history of the issue, and of its Parent for a Story, and returns whether a person approved it.
 * A failed read becomes a refusal, so the issue leaves the queue and the next job doesn't dispatch the same run again.
 */
async function readApproval(host: FactoryHost, number: number, state: RelationshipState): Promise<Approval | { readonly kind: "unreadable"; readonly cause: string }> {
  try {
    const issue = await host.issues.editHistory(number);
    const parent = state.kind === "story" ? await host.issues.editHistory(state.parent.number) : undefined;
    return approvalOf(issue, parent);
  } catch (error) {
    return { kind: "unreadable", cause: error instanceof Error ? error.message : String(error) };
  }
}

/** The agent job: runs the implementer. It holds no GitHub token, so it reads nothing from GitHub. A runner error becomes a failed run. */
export async function implementAgent(
  host: FactoryHost,
  config: RepoConfig,
  input: { readonly issue: ClaimedIssue; readonly notesFile: string; readonly runDir: string; readonly cwd?: string },
): Promise<RunResult> {
  const { issue } = input;
  const prompt = loadPrompt("implementer", {
    ...repoValues(config),
    ISSUE_NUMBER: String(issue.number),
    INPUT_DIR: join(input.runDir, "input"),
    BRANCH: branchFor(issue.number),
    NOTES_FILE: input.notesFile,
  });
  try {
    const run = await host.agent.runForCommits(
      agentRequest(config, {
        role: "implementer",
        access: "edit",
        prompt,
        name: runName("implement", issue.number),
        completionSignals: ALL_SIGNALS,
        idleTimeoutSeconds: 900,
        workspace: { dir: input.runDir, inputs: { "issue.md": issue.context } },
        ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
      }),
    );
    return { commits: run.commits, stdout: run.stdout.slice(-MAX_STDOUT) };
  } catch (error) {
    return { commits: 0, stdout: `<reason>${error instanceof Error ? error.message : String(error)}</reason>` };
  }
}

/**
 * The publish job: judges the run, checks the real diff, and either opens the
 * pull request or reports why not. The agent's commits must already be on the
 * local `branch` (the workflow fetches them from the agent job's bundle).
 */
export async function implementPublish(
  host: FactoryHost,
  config: RepoConfig,
  input: { readonly issue: Issue; readonly result: RunResult; readonly notes: string; readonly runUrl: string; /** The text of `run-summary.json`, when the run left one. */ readonly runSummary?: string },
): Promise<void> {
  const { issue, result } = input;
  const branch = branchFor(issue.number);
  let outcome = judge(result.stdout, result.commits);
  let humanReview = false;
  let scope = "";
  if (outcome.kind === "complete") {
    const paths = await host.git.changedPaths(`origin/${config.defaultBranch}`, branch);
    const guard = guardChanges(paths, config.tiers);
    const scoped = config.prScope(paths);
    if (guard.kind === "refuse") {
      outcome = { kind: "stopped", signal: "SPEC_PROTECTED", reason: guard.reason };
    } else if ("error" in scoped) {
      await applyEvent(host, issue.number, "stopped");
      await host.issues.comment(issue.number, `The factory didn't open a pull request: a pull request has one scope, but ${scoped.error}.\n\nRun: ${input.runUrl}`);
      return;
    } else {
      humanReview = guard.humanReview;
      scope = scoped.scope;
    }
  }
  if (outcome.kind !== "complete") {
    const planned = await applyEvent(host, issue.number, eventFor(outcome));
    const next = planned.to === "Recovering" && outcome.kind !== "limit" ? " The factory retries once." : "";
    await host.issues.comment(issue.number, `${describeOutcome(outcome)}${next}\n\nRun: ${input.runUrl}`);
    return;
  }
  const commitType = commitTypeFor(issue.issueType, config);
  if (commitType === undefined) {
    throw new Error(`issue #${issue.number} maps to no commit type, which the preflight check should have refused`);
  }
  const scaffold = await config.scaffold({
    base: host.git.revision(`origin/${config.defaultBranch}`),
    head: host.git.revision(branch),
    paths: await host.git.changedPaths(`origin/${config.defaultBranch}`, branch),
  });
  if (Object.keys(scaffold).length > 0) {
    await host.git.commitFiles(branch, `chore(${scope}): add ${Object.keys(scaffold).sort().join(", ")}`, scaffold);
  }
  const review = humanReview ? "This change touches paths that need human review.\n\n" : "";
  const skills = skippedSkillsNote(input.runSummary);
  await host.git.push(branch, branch);
  await host.prs.create({
    head: branch,
    base: config.defaultBranch,
    title: prTitle(commitType, scope, issue.title),
    body: prBody(issue.number, input.notes, `${review}${skills}`),
  });
  await applyEvent(host, issue.number, "pr-opened");
}

/** Names each Skill that the Role contract requires and the run didn't invoke (R-FACTORY-006). It only reports, so it never throws. */
function skippedSkillsNote(text: string | undefined): string {
  const cannotCheck = (cause: string): string => `The factory couldn't check which Skills the implementer loaded, because ${cause}.\n\n`;
  if (text === undefined) return cannotCheck("the run left no run summary or transcript");
  const summary = parseRunSummary(text);
  if (summary === undefined) return cannotCheck("the run summary is malformed");
  if (!summary.finished) return cannotCheck("the run didn't finish");
  if (summary.transcript === "missing") return cannotCheck("the run left no run summary or transcript");
  const skipped = contractRequiredSkills("implementer").filter((skill) => !summary.invoked.includes(skill));
  if (skipped.length === 0) return "";
  return `The implementer didn't load these Skills, which its Role contract requires: ${skipped.map((skill) => `\`${skill}\``).join(", ")}.\n\n`;
}

/** Reads the fields of a run summary that the Skill check uses, or returns undefined when the text doesn't hold them. */
function parseRunSummary(text: string): Pick<RunSummary, "invoked" | "transcript" | "finished"> | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const { invoked, transcript, finished } = value as Record<string, unknown>;
  if (!Array.isArray(invoked) || !invoked.every((skill) => typeof skill === "string")) return undefined;
  if (transcript !== "read" && transcript !== "missing") return undefined;
  if (typeof finished !== "boolean") return undefined;
  return { invoked, transcript, finished };
}

/** The recover job: the agent job died, so the run counts as failed. */
export async function implementRecover(host: FactoryHost, input: { readonly issueNumber: number; readonly runUrl: string }): Promise<void> {
  const planned = await applyEvent(host, input.issueNumber, "run-failed");
  const next = planned.to === "Recovering" ? "The factory retries once." : "A person must decide what happens next.";
  await host.issues.comment(input.issueNumber, `The workflow run stopped before the implementer finished. ${next}\n\nRun: ${input.runUrl}`);
}

/**
 * The next job: dispatches another run while issues remain that the claim job would pick or refuse.
 * Returns how many remain, and the Waiting issues that it skipped.
 */
export async function implementNextRun(host: FactoryHost, config: RepoConfig): Promise<{ readonly count: number; readonly waiting: readonly WaitingIssue[] }> {
  const queue = await claimQueue(host, await host.issues.list(LABELS.implement), config.priorityLabels);
  if (queue.actionable.length > 0) {
    await host.dispatch(WORKFLOW_FILES.implement, {});
  }
  return { count: queue.actionable.length, waiting: queue.waiting };
}

/** The next job for the command: returns how many issues remain that the claim job would pick or refuse. */
export async function implementNext(host: FactoryHost, config: RepoConfig): Promise<number> {
  return (await implementNextRun(host, config)).count;
}
