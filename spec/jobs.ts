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
import type { FactoryHost } from "../shared/host.ts";
import { applyEvent, type Issue } from "../shared/issue.ts";
import { isScopeLabel, LABELS, scopeLabel } from "../shared/labels.ts";
import { stageOf } from "../shared/lifecycle.ts";
import { StepError, stepGroup } from "../shared/step.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";
import { isSplitFrom, specCommentText, splitNote } from "./apply-comment.ts";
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
  const openCandidates = await host.issues.list(LABELS.candidate);
  const opened: number[] = [];
  for (const spec of others) {
    const found = openCandidates.find((other) => other.labels.includes(scopeLabel(spec.scope)) && isSplitFrom(issue.number, other.body));
    opened.push(
      found?.number ??
        (await host.issues.create({
          title: `${issue.title} (${spec.scope})`,
          body: composeBody(spec.text, splitNote(issue.number), input.specBase),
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
    await host.issues.comment(issue.number, await specCommentText(host, { origin: issue.number, opened, openCandidates, skipped }));
  }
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
