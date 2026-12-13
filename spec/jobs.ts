// The spec flow's jobs. factory-spec.yml runs them in order:
//
//   fetch    default token, no model: may the flow run on this issue?
//   agent    agent credential, read-only: write and check one spec per scope
//   apply    default token, no model: write the first spec into the issue and
//            open a Specced issue for each other one, or record the failure
//   blocked  default token, no model: the agent job itself died
//
// A failed spec retries once through a dispatch, then blocks the issue.

import type { RepoConfig } from "../shared/config.ts";
import type { FactoryHost } from "../shared/host.ts";
import { applyEvent, formatIssue, type Issue } from "../shared/issue.ts";
import { isScopeLabel, LABELS, scopeLabel } from "../shared/labels.ts";
import { stageOf } from "../shared/lifecycle.ts";
import { loadPrompt, repoValues } from "../shared/prompt.ts";
import { agentRequest } from "../shared/runner.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";
import { composeBody, filesOf, originalNoteOf, specProblems } from "./spec-output.ts";
import { loadTemplate, templateNameFor } from "./spec-template.ts";

export type FetchResult = { readonly go: false; readonly reason: string } | { readonly go: true; readonly issue: Issue };

/** One spec and the one scope it targets. */
export interface ScopedSpec {
  readonly text: string;
  readonly scope: string;
}

export interface SpecResult {
  readonly ok: boolean;
  readonly problems: readonly string[];
  /** The specs, one per scope, when the agent produced usable ones. The first one replaces the issue. */
  readonly specs?: readonly ScopedSpec[];
}

/** Returns the text of each `<spec>` block inside the specifier's `<specs>` output. */
function specBlocks(output: string): string[] {
  return [...output.matchAll(/<spec>([\s\S]*?)<\/spec>/g)].map((match) => (match[1] ?? "").trim());
}

/** The fetch job: reads the issue and decides whether the spec flow may run on it. */
export async function specFetch(host: FactoryHost, input: { readonly issueNumber: number }): Promise<FetchResult> {
  const issue = await host.issues.view(input.issueNumber);
  const stage = stageOf(issue.labels);
  if (stage !== "NeedsSpec" && stage !== "Respeccing") {
    return { go: false, reason: `issue #${issue.number} is at stage ${stage}` };
  }
  if (issue.labels.includes(LABELS.waiting)) {
    return { go: false, reason: `issue #${issue.number} is waiting for a usage limit to reset` };
  }
  return { go: true, issue };
}

/** The agent job: runs the specifier and checks its output. A runner error becomes a problem. */
export async function specAgent(host: FactoryHost, config: RepoConfig, input: { readonly issue: Issue; readonly cwd?: string }): Promise<SpecResult> {
  const { issue } = input;
  const values = repoValues(config);
  const template = loadTemplate(templateNameFor(issue.issueType, config), values);
  const prompt = loadPrompt("specifier", { ...values, ISSUE_NUMBER: String(issue.number), ISSUE_CONTEXT: formatIssue(issue), TEMPLATE: template.text });
  try {
    const run = await host.agent.runForText(
      agentRequest(config, { role: "specifier", access: "read-only", prompt, name: `spec-${issue.number}`, ...(input.cwd === undefined ? {} : { cwd: input.cwd }) }),
      "specs",
    );
    const texts = specBlocks(run.output);
    if (texts.length === 0) {
      return { ok: false, problems: ["the output has no <spec> block inside <specs>"] };
    }
    const problems: string[] = [];
    const specs: ScopedSpec[] = [];
    for (const [index, text] of texts.entries()) {
      const label = texts.length === 1 ? "" : `spec ${index + 1}: `;
      problems.push(...(await specProblems(text, template.required, config, host.git.revision("HEAD"))).map((problem) => `${label}${problem}`));
      const scoped = config.prScope(filesOf(text));
      if ("scope" in scoped) {
        if (specs.some((spec) => spec.scope === scoped.scope)) {
          problems.push(`${label}another spec already targets the scope ${scoped.scope}; write one spec per scope`);
        }
        specs.push({ text, scope: scoped.scope });
      }
    }
    return problems.length === 0 ? { ok: true, problems, specs } : { ok: false, problems };
  } catch (error) {
    return { ok: false, problems: [error instanceof Error ? error.message : String(error)] };
  }
}

/**
 * The apply job: writes the first good spec into the issue and opens a
 * Specced issue for each other scope, or records the failure.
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
  const split = opened.length === 0 ? "" : ` The change spans several scopes, so the factory opened one spec per other scope: ${opened.map((number) => `#${number}`).join(", ")}.`;
  // A repeat run already told the reader; a second comment would only duplicate it.
  if (!repeated) {
    await host.issues.comment(issue.number, `The specifier wrote a spec into this issue.${split} Review it. To start the implementer, add the implement label.`);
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
