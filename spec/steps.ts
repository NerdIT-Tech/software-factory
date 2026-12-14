// The steps of the spec flow's agent job. specAgent (jobs.ts) composes them
// into two step groups: prepare the prompt, then run the specifier and check
// what it wrote.

import type { RepoConfig } from "../shared/config.ts";
import { formatIssue, type Issue } from "../shared/issue.ts";
import { loadPrompt, repoValues } from "../shared/prompt.ts";
import { agentRequest } from "../shared/runner.ts";
import { agenticStep, deterministicStep } from "../shared/step.ts";
import { filesOf, specProblems } from "./spec-output.ts";
import { loadTemplate, templateNameFor, type SpecTemplate } from "./spec-template.ts";

/** One spec and the one scope it targets. */
export interface ScopedSpec {
  readonly text: string;
  readonly scope: string;
}

/** What the agent job returns: the problems found, and the specs when there are none. */
export interface SpecResult {
  readonly ok: boolean;
  readonly problems: readonly string[];
  /** The specs, one per scope, when the agent produced usable ones. The first one replaces the issue. */
  readonly specs?: readonly ScopedSpec[];
}

/** The issue to write a spec for, with the repository's config. */
export interface SpecRequest {
  readonly config: RepoConfig;
  readonly issue: Issue;
  /** The text of the prompt's "Related issues" section, from the fetch job. */
  readonly relatedIssues: string;
  readonly cwd?: string;
}

/** What each step after template selection needs: the repository's config and the chosen template. */
export interface SpecContext {
  readonly config: RepoConfig;
  readonly template: SpecTemplate;
}

/** The base of each type after template selection: it carries the context from step to step. */
export interface WithSpecContext {
  readonly context: SpecContext;
}

/** The request after `selectTemplate`: the issue and the chosen template. */
export interface TemplatedRequest extends WithSpecContext {
  readonly issue: Issue;
  readonly relatedIssues: string;
  readonly cwd?: string;
}

/** The request after `buildPrompt`: everything the specifier needs to run. */
export interface SpecifierPrompt extends TemplatedRequest {
  readonly prompt: string;
}

/** The specifier's raw output, after `runSpecifier`. */
export interface SpecifierOutput extends WithSpecContext {
  readonly output: string;
}

/** The spec texts that `parseOutput` found in the output. */
export interface ParsedSpecs extends WithSpecContext {
  readonly texts: readonly string[];
  /**
   * The problems of the output as a whole, such as an output with no spec.
   * A step group doesn't stop early, so a normal failure travels to
   * `assignScopes` in this list. No step between has to check for it.
   */
  readonly problems: readonly string[];
}

/** One spec that the specifier wrote, with the problems found in it. `assignScopes` adds each spec's label. */
export interface SpecDraft {
  readonly text: string;
  readonly problems: readonly string[];
}

/** The specs after `validateSpecs`, each with its problems. */
export interface CheckedSpecs extends WithSpecContext {
  readonly drafts: readonly SpecDraft[];
  /** The problems of the output as a whole, passed on from `parseOutput`. */
  readonly problems: readonly string[];
}

/** The label that tells one spec from the others in a problem message. Empty when there is only one spec. */
function specLabel(count: number, index: number): string {
  return count === 1 ? "" : `spec ${index + 1}: `;
}

/** Picks the Spec template for the issue's labels. */
export const selectTemplate = deterministicStep("select-template", (input: SpecRequest): TemplatedRequest => {
  const { config, ...rest } = input;
  return { ...rest, context: { config, template: loadTemplate(templateNameFor(input.issue.issueType, config), repoValues(config)) } };
});

/** Fills the specifier's prompt. */
export const buildPrompt = deterministicStep("build-prompt", (input: TemplatedRequest): SpecifierPrompt => ({
  ...input,
  prompt: loadPrompt("specifier", {
    ...repoValues(input.context.config),
    ISSUE_NUMBER: String(input.issue.number),
    ISSUE_CONTEXT: formatIssue(input.issue),
    RELATED_ISSUES: input.relatedIssues,
    TEMPLATE: input.context.template.text,
  }),
}));

/** Runs the specifier. This is the only step that runs a model. */
export const runSpecifier = agenticStep("run-specifier", async (input: SpecifierPrompt, host): Promise<SpecifierOutput> => {
  const run = await host.agent.runForText(
    agentRequest(input.context.config, {
      role: "specifier",
      access: "read-only",
      prompt: input.prompt,
      name: `spec-${input.issue.number}`,
      ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
    }),
    "specs",
  );
  return { context: input.context, output: run.output };
});

/** Returns the text of each `<spec>` block inside the specifier's `<specs>` output. */
export const parseOutput = deterministicStep("parse-output", (input: SpecifierOutput): ParsedSpecs => {
  const texts = [...input.output.matchAll(/<spec>([\s\S]*?)<\/spec>/g)].map((match) => (match[1] ?? "").trim());
  const problems = texts.length === 0 ? ["the output has no <spec> block inside <specs>"] : [];
  return { context: input.context, texts, problems };
});

/** Checks each spec against the template and the repository's rules. */
export const validateSpecs = deterministicStep("validate-specs", async (input: ParsedSpecs, host): Promise<CheckedSpecs> => {
  const { config, template } = input.context;
  const drafts: SpecDraft[] = [];
  for (const text of input.texts) {
    drafts.push({ text, problems: await specProblems(text, template.required, config, host.git.revision("HEAD")) });
  }
  return { context: input.context, drafts, problems: input.problems };
});

/** Assigns each spec its scope and builds the result. Two specs may not share a scope. */
export const assignScopes = deterministicStep("assign-scopes", (input: CheckedSpecs): SpecResult => {
  const problems = [...input.problems];
  const specs: ScopedSpec[] = [];
  for (const [index, draft] of input.drafts.entries()) {
    const label = specLabel(input.drafts.length, index);
    problems.push(...draft.problems.map((problem) => `${label}${problem}`));
    const scoped = input.context.config.prScope(filesOf(draft.text));
    if ("scope" in scoped) {
      if (specs.some((spec) => spec.scope === scoped.scope)) {
        problems.push(`${label}another spec already targets the scope ${scoped.scope}; write one spec per scope`);
      }
      specs.push({ text: draft.text, scope: scoped.scope });
    }
  }
  return problems.length === 0 ? { ok: true, problems, specs } : { ok: false, problems };
});
