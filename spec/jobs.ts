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
import { stageOf, type Stage } from "../shared/lifecycle.ts";
import { moveOnce } from "../shared/move.ts";
import { storiesOf } from "../shared/relationships.ts";
import { stripScopeSuffixes } from "../shared/scope-suffix.ts";
import { StepError, stepGroup } from "../shared/step.ts";
import { isUsageLimit, usageLimitReset } from "../shared/usage-limit.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";
import { isSplitFrom, specCommentText, splitNote } from "./apply-comment.ts";
import { planLinks, writeLinks, type Link } from "./links.ts";
import { readRelatedIssues } from "./related-issues.ts";
import { composeBody, originalNoteOf } from "./spec-output.ts";
import { openStories } from "./stories.ts";
import { assignScopes, buildPrompt, parseOutput, runSpecifier, selectTemplate, validateSpecs, type ScopedSpec, type SpecResult, type UsageLimit } from "./steps.ts";

export type { ScopedSpec, SpecResult };

export type FetchResult = { readonly go: false; readonly reason: string } | { readonly go: true; readonly issue: Issue; readonly relatedIssues: string };

/** Picks the template and fills the prompt. An error here is a bug in the factory, so it isn't a spec problem. */
const prepareGroup = stepGroup("spec:prepare", selectTemplate, buildPrompt);

/** Runs the specifier, then checks its output and assigns each spec its scope. */
const checkGroup = stepGroup("spec:check", runSpecifier, parseOutput, validateSpecs, assignScopes);

/**
 * The fetch job: reads the issue and decides whether the spec flow may run on
 * it. A Parent with a Story that is closed or past Specced goes to Blocked
 * instead. When the flow may run, it also reads the related issues that the
 * specifier gets as an input file. A failed read throws, so the run fails with no label change.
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
  // A new spec rewrites the Stories, so it may not start once a Story is under way.
  const moved = await storiesMovedOn(host, issue.number);
  if (moved.length > 0) {
    await applyEvent(host, issue.number, "stopped");
    await host.issues.comment(
      issue.number,
      `The specifier didn't run, because a new spec would rewrite work that is under way. These Stories have moved on from Specced:\n\n${moved.map((story) => `- #${story.number} ${JSON.stringify(story.title)}: ${story.stage}`).join("\n")}\n\nA person decides what happens next.`,
    );
    return { go: false, reason: `issue #${issue.number} has Stories that have moved on: ${moved.map((story) => `#${story.number}`).join(", ")}` };
  }
  return { go: true, issue, relatedIssues: await readRelatedIssues(host, issue) };
}

/** Returns each Story of the issue that is closed or at a stage other than Specced, with that stage. Throws when a read fails. */
async function storiesMovedOn(host: FactoryHost, number: number): Promise<{ number: number; title: string; stage: string }[]> {
  const moved: { number: number; title: string; stage: string }[] = [];
  for (const story of await storiesOf(host, number)) {
    const stage = story.state === "closed" ? "closed" : stageOf((await host.issues.view(story.number)).labels);
    if (stage !== "Specced") {
      moved.push({ number: story.number, title: story.title, stage });
    }
  }
  return moved;
}

/**
 * The agent job: runs the specifier and checks its output. A runner error
 * becomes a problem, except an error that carries a usage-limit message: that
 * becomes a `limit` result with no problems. Only a thrown error counts, so a
 * specifier that returns output that quotes a limit message hit no limit.
 */
export async function specAgent(host: FactoryHost, config: RepoConfig, input: { readonly issue: Issue; readonly relatedIssues: string; readonly runDir: string; readonly cwd?: string }): Promise<SpecResult> {
  const prepared = await prepareGroup.run(host, { config, issue: input.issue, relatedIssues: input.relatedIssues, runDir: input.runDir, ...(input.cwd === undefined ? {} : { cwd: input.cwd }) });
  try {
    return await checkGroup.run(host, prepared);
  } catch (error) {
    const cause = error instanceof StepError ? error.cause : error;
    const message = cause instanceof Error ? cause.message : String(cause);
    if (isUsageLimit(message)) {
      const resetsAt = usageLimitReset(message);
      return { ok: false, problems: [], limit: resetsAt === undefined ? {} : { resetsAt: resetsAt.toISOString() } };
    }
    return { ok: false, problems: [message] };
  }
}

/**
 * The apply job: writes the first good spec into the issue and opens a
 * Specced issue for each other scope, or records the failure. It then adds the
 * Dependency links: each extra Spec waits for the origin, and each `blocked-by`
 * reference becomes a link. Each Story of a Spec opens as a sub-issue of the
 * issue that holds the Spec. It only adds links, and a link that fails to write
 * never fails the job (R-FACTORY-005).
 */
export async function specApply(host: FactoryHost, input: { readonly issue: Issue; readonly result: SpecResult; readonly specBase?: string }): Promise<void> {
  const { issue, result } = input;
  const [first, ...others] = result.specs ?? [];
  // Read before the first write: the issue the caller passed predates the run, and a person may have edited it since.
  const current = await host.issues.view(issue.number);
  const stage = stageOf(current.labels);
  // A person decided about an issue at any other stage, so the job writes nothing, not even for a failed result.
  // At Specced, a failed result needs no retry either, because a person already has a Spec.
  if (stage !== "NeedsSpec" && stage !== "Respeccing" && stage !== "Specced") {
    console.log(`Skipping: issue #${issue.number} is at stage ${stage}.`);
    return;
  }
  if (result.limit !== undefined) {
    // At Specced a person already has a Spec, so a limit needs no pause.
    if (stage !== "Specced" && !current.labels.includes(LABELS.waiting)) {
      // The comment comes first and the mark last, so the mark shows that the move is finished.
      // A run that stops between the two writes leaves no mark, so a rerun posts the comment again and adds the mark, and the reader never misses the reason.
      // A run that finds the mark writes nothing (R-FACTORY-003).
      await host.issues.comment(issue.number, limitComment(result.limit));
      await applyEvent(host, issue.number, "limit-hit");
    }
    return;
  }
  if (!result.ok || first === undefined) {
    if (stage !== "Specced") {
      await failSpec(host, issue.number, result.problems);
    }
    return;
  }
  // A run that repeats on the same result finds the issue already Specced, and a person may have edited its Spec since.
  const repeated = stage === "Specced";
  if (!repeated) {
    // The body write must stay before the label edit: a run that stops between them finds the body written, and a rerun at Specced then skips this write.
    await host.issues.setBody(issue.number, composeBody(first.text, originalNoteOf(current.body), input.specBase));
    await applyEvent(host, issue.number, "spec-finished");
  }
  // The config lists no scopes, so a scope is known from the run's Specs or from the issue's own scope labels.
  const runScopes = new Set((result.specs ?? []).map((spec) => spec.scope));
  const knownScopes = (name: string): boolean => runScopes.has(name) || current.labels.includes(scopeLabel(name));
  // A type that a person set always wins. The Stories and extra Specs below take the type that the issue holds now.
  const issueType = current.issueType ?? first.issueType;
  if (current.issueType === undefined && first.issueType !== undefined) {
    await host.issues.setIssueType(issue.number, first.issueType);
  }
  const titleNotes: string[] = [];
  const parentTitle = await syncTitle(host, current, first.scope, knownScopes, titleNotes);
  await syncScopeLabel(host, current, first.scope);
  // A retry must not open an issue twice, so reuse the open candidate that already carries this split's note and scope.
  const openCandidates = await host.issues.list(LABELS.candidate);
  const opened: number[] = [];
  // Each issue that holds a Spec is the Parent of that Spec's Stories.
  const parents: { number: number; title: string; spec: ScopedSpec }[] = [{ number: issue.number, title: parentTitle, spec: first }];
  for (const spec of others) {
    const found = openCandidates.find((other) => other.labels.includes(scopeLabel(spec.scope)) && isSplitFrom(issue.number, other.body));
    const title = `${stripScopeSuffixes(current.title, knownScopes).title} (${spec.scope})`;
    const number =
      found?.number ??
      (await host.issues.create({
        title,
        body: composeBody(spec.text, splitNote(issue.number), input.specBase),
        labels: [LABELS.candidate, scopeLabel(spec.scope)],
        issueType,
      }));
    opened.push(number);
    parents.push({ number, title: found?.title ?? title, spec });
  }
  const storyLinks: Link[] = [];
  const storyNotes: string[] = [];
  const opening: { number: number; stories: readonly number[] }[] = [];
  for (const parent of parents) {
    const { numbers, links, notes } = await openStories(host, { number: parent.number, title: parent.title, scope: parent.spec.scope, issueType }, parent.spec.stories, input.specBase);
    storyLinks.push(...links);
    storyNotes.push(...notes);
    opening.push({ number: parent.number, stories: numbers });
  }
  const skipped = [...titleNotes, ...storyNotes, ...(await writeLinks(host, [...planLinks(issue.number, [first, ...others], opened), ...storyLinks]))];
  // A repeat run already told the reader; a second comment would only duplicate it.
  if (!repeated) {
    await host.issues.comment(issue.number, await specCommentText(host, { origin: issue.number, opened, openCandidates, skipped, parents: opening }));
  }
}

/**
 * Replaces the scope suffix of the issue's title with `scope` when the suffix names another known scope.
 * A title without a known suffix stays as it is. A failed edit adds a note and never fails the job.
 * Returns the title that the issue holds afterwards.
 */
async function syncTitle(host: FactoryHost, issue: Issue, scope: string, known: (scope: string) => boolean, notes: string[]): Promise<string> {
  const { title: stripped, lastScope } = stripScopeSuffixes(issue.title, known);
  if (lastScope === undefined || lastScope === scope) return issue.title;
  const title = `${stripped} (${scope})`;
  try {
    await host.issues.setTitle(issue.number, title);
    return title;
  } catch (error) {
    notes.push(`#${issue.number}: its title stays ${JSON.stringify(issue.title)}, because the title edit failed: ${error instanceof Error ? error.message : String(error)}.`);
    return issue.title;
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
  const reasons = [`The workflow run stopped before the specifier finished: ${input.runUrl}`];
  await moveOnce(host, {
    number: input.issueNumber,
    event: "spec-failed",
    runUrl: input.runUrl,
    comment: (to) => failureComment(to, reasons),
  });
}

/** Writes `time` in UTC as `2023-11-14 22:13 UTC`. */
function utc(time: Date): string {
  return `${time.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** The comment for a usage limit: the request waits, and the limit spends no attempt. */
function limitComment(limit: UsageLimit): string {
  const resets = limit.resetsAt === undefined ? undefined : new Date(limit.resetsAt);
  const time = resets === undefined || Number.isNaN(resets.getTime()) ? "" : ` The limit resets at ${utc(resets)}.`;
  return `The specifier hit a usage limit. The Spec request is waiting for the limit to reset.${time}`;
}

/** The comment for a failed spec run: the first failure retries once, and the second hands the issue to a person. */
function failureComment(to: Stage, reasons: readonly string[]): string {
  const list = reasons.map((reason) => `- ${reason}`).join("\n");
  return to === "Respeccing" ? `The specifier failed, so the factory retries once.\n\n${list}` : `The specifier failed twice, so a person must decide what happens next.\n\n${list}`;
}

/**
 * Records a failed spec run. The first failure retries once through a
 * dispatch, because a label edit with the default token starts no workflow.
 * The second failure blocks the issue for a person.
 */
async function failSpec(host: FactoryHost, number: number, reasons: readonly string[]): Promise<void> {
  const planned = await applyEvent(host, number, "spec-failed");
  await host.issues.comment(number, failureComment(planned.to, reasons));
  if (planned.to === "Respeccing") {
    await host.dispatch(WORKFLOW_FILES.spec, { issue: String(number) });
  }
}
