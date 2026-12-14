// The spec flow's jobs. factory-spec.yml runs them in order:
//
//   fetch    default token, no model: may the flow run on this issue?
//   agent    agent credential, read-only: write and check one spec per scope
//   apply    default token, no model: write the first spec into the issue,
//            open a Specced issue for each other one, and add their
//            Dependency links, or record the failure
//   blocked  default token, no model: the agent job itself died
//
// A failed spec retries once through a dispatch, then blocks the issue.

import type { RepoConfig } from "../shared/config.ts";
import type { FactoryHost, LinkedIssue } from "../shared/host.ts";
import { applyEvent, type Issue } from "../shared/issue.ts";
import { isScopeLabel, LABELS, scopeLabel } from "../shared/labels.ts";
import { stageOf } from "../shared/lifecycle.ts";
import { StepError, stepGroup } from "../shared/step.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";
import { writeLinks, type Link } from "./links.ts";
import { readRelatedIssues } from "./related-issues.ts";
import { composeBody, originalNoteOf } from "./spec-output.ts";
import { assignScopes, buildPrompt, parseOutput, runSpecifier, selectTemplate, validateSpecs, type ScopedSpec, type SpecResult } from "./steps.ts";

export type { ScopedSpec, SpecResult };

export type FetchResult = { readonly go: false; readonly reason: string } | { readonly go: true; readonly issue: Issue; readonly relatedIssues: string };

/** Picks the template and fills the prompt. An error here is a bug in the factory, so it isn't a spec problem. */
const prepareGroup = stepGroup("spec:prepare", selectTemplate, buildPrompt);

/** Runs the specifier, then checks its output and assigns each spec its scope. */
const checkGroup = stepGroup("spec:check", runSpecifier, parseOutput, validateSpecs, assignScopes);

/**
 * The fetch job: reads the issue and decides whether the spec flow may run on
 * it. When it may, it also reads the text of the prompt's "Related issues"
 * section. A failed read throws, so the run fails with no label change.
 */
export async function specFetch(host: FactoryHost, input: { readonly issueNumber: number }): Promise<FetchResult> {
  const issue = await host.issues.view(input.issueNumber);
  const stage = stageOf(issue.labels);
  if (stage !== "NeedsSpec" && stage !== "Respeccing") {
    return { go: false, reason: `issue #${issue.number} is at stage ${stage}` };
  }
  if (issue.labels.includes(LABELS.waiting)) {
    return { go: false, reason: `issue #${issue.number} is waiting for a usage limit to reset` };
  }
  return { go: true, issue, relatedIssues: await readRelatedIssues(host, issue) };
}

/** The agent job: runs the specifier and checks its output. A runner error becomes a problem. */
export async function specAgent(host: FactoryHost, config: RepoConfig, input: { readonly issue: Issue; readonly relatedIssues: string; readonly cwd?: string }): Promise<SpecResult> {
  const prepared = await prepareGroup.run(host, { config, issue: input.issue, relatedIssues: input.relatedIssues, ...(input.cwd === undefined ? {} : { cwd: input.cwd }) });
  try {
    return await checkGroup.run(host, prepared);
  } catch (error) {
    const cause = error instanceof StepError ? error.cause : error;
    return { ok: false, problems: [cause instanceof Error ? cause.message : String(cause)] };
  }
}

/**
 * The apply job: writes the first good spec into the issue and opens a
 * Specced issue for each other scope, or records the failure. It then adds the
 * Dependency links: each extra Spec waits for the origin, and each `blocked-by`
 * reference becomes a link. It only adds links, and a link that fails to write
 * never fails the job (R-FACTORY-005).
 */
export async function specApply(host: FactoryHost, input: { readonly issue: Issue; readonly result: SpecResult; readonly specBase?: string }): Promise<void> {
  const { issue, result } = input;
  const [first, ...others] = result.specs ?? [];
  if (!result.ok || first === undefined) {
    await failSpec(host, issue.number, result.problems);
    return;
  }
  // Read again: the issue the caller passed may predate an earlier run's label edits.
  const current = await host.issues.view(issue.number);
  // A run that repeats on the same result finds the issue already Specced.
  const repeated = stageOf(current.labels) === "Specced";
  await host.issues.setBody(issue.number, composeBody(first.text, originalNoteOf(issue.body), input.specBase));
  if (!repeated) {
    await applyEvent(host, issue.number, "spec-finished");
  }
  await syncScopeLabel(host, current, first.scope);
  // A retry must not open an issue twice, so reuse the open candidate that already carries this split's note and scope.
  const note = `Split from #${issue.number}.`;
  const openCandidates = await host.issues.list(LABELS.candidate);
  const opened: number[] = [];
  for (const spec of others) {
    const found = openCandidates.find((other) => other.labels.includes(scopeLabel(spec.scope)) && other.body.includes(note));
    opened.push(
      found?.number ??
        (await host.issues.create({
          title: `${issue.title} (${spec.scope})`,
          body: composeBody(spec.text, note, input.specBase),
          labels: [LABELS.candidate, scopeLabel(spec.scope)],
          issueType: issue.issueType,
        })),
    );
  }
  // Spec 1 is the origin; spec k + 1 is the k-th issue opened. A split is a star, so each extra Spec waits for the origin.
  const numberOf = (index: number): number => (index === 0 ? issue.number : (opened[index - 1] ?? issue.number));
  const links: Link[] = [first, ...others].flatMap((spec, index) => {
    const own = numberOf(index);
    const siblings = index === 0 ? [] : [0, ...spec.blockedBy.specIndexes];
    return [
      ...siblings.map((sibling) => ({ issue: own, blocker: numberOf(sibling), declared: false })),
      ...spec.blockedBy.issues.map((blocker) => ({ issue: own, blocker, declared: true })),
    ];
  });
  const skipped = await writeLinks(host, links);
  // A repeat run already told the reader; a second comment would only duplicate it.
  if (!repeated) {
    const earlierSplits = openCandidates.filter((other) => other.body.includes(note)).map((other) => other.number);
    const origin = await originNote(host, issue.number, note, opened, earlierSplits);
    await host.issues.comment(issue.number, specCommentText(opened, origin, skipped));
  }
}

/** Joins issue numbers as "#1", "#1 and #2", or "#1, #2, and #3". */
function issueList(numbers: readonly number[]): string {
  const refs = numbers.map((number) => `#${number}`);
  return refs.length <= 2 ? refs.join(" and ") : `${refs.slice(0, -1).join(", ")}, and ${refs.at(-1)}`;
}

/**
 * Names what a person must look at on the origin, and adds no links for it.
 * An extra Spec from an earlier run that this run no longer produces stays
 * open for a person to close. On a split, the origin's other Dependents are
 * named, so a person decides whether each must also wait for a new spec. A
 * failed read becomes a note, not a failed job.
 */
async function originNote(host: FactoryHost, origin: number, splitNote: string, opened: readonly number[], earlierSplits: readonly number[]): Promise<string> {
  let blocking: LinkedIssue[];
  try {
    blocking = (await host.issues.blocking(origin)).filter((other) => other.state === "open");
  } catch (error) {
    return ` The factory couldn't read the issues that wait for this issue: ${error instanceof Error ? error.message : String(error)}.`;
  }
  const isSplit = (other: LinkedIssue) => other.body.includes(splitNote);
  const stale = [...new Set([...earlierSplits, ...blocking.filter(isSplit).map((other) => other.number)])].filter((number) => !opened.includes(number));
  const dependents = opened.length === 0 ? [] : blocking.filter((other) => !isSplit(other)).map((other) => other.number);
  const one = (list: readonly unknown[], single: string, plural: string) => (list.length === 1 ? single : plural);
  const staleText = stale.length === 0 ? "" : ` This run no longer produces ${issueList(stale)}, so ${one(stale, "it stays", "they stay")} open. Close ${one(stale, "it", "each one")} that the change no longer needs.`;
  const dependentsText =
    dependents.length === 0
      ? ""
      : ` ${issueList(dependents)} ${one(dependents, "waits", "wait")} for this issue. The factory added no links for ${one(dependents, "it", "them")}, so decide whether ${one(dependents, "it", "each")} must also wait for a new spec.`;
  return `${staleText}${dependentsText}`;
}

/** The comment that tells a person the spec is written, what split off, and which links need a look. */
function specCommentText(opened: readonly number[], origin: string, skipped: readonly string[]): string {
  const split = opened.length === 0 ? "" : ` The change spans several scopes, so the factory opened one spec per other scope: ${opened.map((number) => `#${number}`).join(", ")}. Each one waits for this issue.`;
  const links = skipped.length === 0 ? "" : `\n\nThe factory didn't write these links:\n\n${skipped.map((line) => `- ${line}`).join("\n")}`;
  return `The specifier wrote a spec into this issue.${split}${origin} Review it. To start the implementer, add the implement label.${links}`;
}

/** Gives the issue the scope label of its spec and removes any other scope label. Changes nothing when the labels already match. */
async function syncScopeLabel(host: FactoryHost, issue: Issue, scope: string): Promise<void> {
  const scopeLabelToAdd = scopeLabel(scope);
  const staleScopeLabels = issue.labels.filter((label) => isScopeLabel(label) && label !== scopeLabelToAdd);
  const missing = !issue.labels.includes(scopeLabelToAdd);
  if (missing || staleScopeLabels.length > 0) {
    await host.issues.editLabels(issue.number, { add: missing ? [scopeLabelToAdd] : [], remove: staleScopeLabels });
  }
}

/** The blocked job: the agent job failed or was cancelled, so no result exists. */
export async function specBlocked(host: FactoryHost, input: { readonly issueNumber: number; readonly runUrl: string }): Promise<void> {
  await failSpec(host, input.issueNumber, [`The workflow run stopped before the specifier finished: ${input.runUrl}`]);
}

/**
 * Records a failed spec run. The first failure retries once through a
 * dispatch, because a label edit with the default token starts no workflow.
 * The second failure blocks the issue for a person.
 */
async function failSpec(host: FactoryHost, number: number, reasons: readonly string[]): Promise<void> {
  const planned = await applyEvent(host, number, "spec-failed");
  const list = reasons.map((reason) => `- ${reason}`).join("\n");
  if (planned.to === "Respeccing") {
    await host.issues.comment(number, `The specifier failed, so the factory retries once.\n\n${list}`);
    await host.dispatch(WORKFLOW_FILES.spec, { issue: String(number) });
    return;
  }
  await host.issues.comment(number, `The specifier failed twice, so a person must decide what happens next.\n\n${list}`);
}
