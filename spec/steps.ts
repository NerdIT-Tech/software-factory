// The steps of the spec flow's agent job. specAgent (jobs.ts) composes them
// into two step groups: prepare the prompt, then run the specifier and check
// what it wrote.

import type { RepoConfig } from "../shared/config.ts";
import { formatIssue, type Issue } from "../shared/issue.ts";
import { loadPrompt, repoValues } from "../shared/prompt.ts";
import { agentRequest } from "../shared/runner.ts";
import { agenticStep, deterministicStep } from "../shared/step.ts";
import type { ScopedSpec, SpecResult } from "./jobs.ts";
import { filesOf, specProblems } from "./spec-output.ts";
import { loadTemplate, templateNameFor, type SpecTemplate } from "./spec-template.ts";

export interface SpecInput {
  readonly config: RepoConfig;
  readonly issue: Issue;
  readonly cwd?: string;
}

/** What each step after template selection needs: the repository's config and the chosen template. */
export interface SpecContext {
  readonly config: RepoConfig;
  readonly template: SpecTemplate;
}

export interface WithTemplate {
  readonly context: SpecContext;
  readonly issue: Issue;
  readonly cwd?: string;
}

export interface WithPrompt extends WithTemplate {
  readonly prompt: string;
}

export interface WithOutput {
  readonly context: SpecContext;
  readonly output: string;
}

export interface Parsed {
  readonly context: SpecContext;
  readonly texts: readonly string[];
  /** The problems of the output as a whole, such as an output with no spec. */
  readonly problems: readonly string[];
}

/** One spec that the specifier wrote, with the problems found in it, each already prefixed with its spec number. */
export interface SpecDraft {
  readonly text: string;
  readonly problems: readonly string[];
}

export interface Validated {
  readonly context: SpecContext;
  readonly drafts: readonly SpecDraft[];
  /** The problems of the output as a whole, passed on from `parseOutput`. */
  readonly problems: readonly string[];
}

/** The label that tells one spec from the others in a problem message. Empty when there is only one spec. */
function specLabel(count: number, index: number): string {
  return count === 1 ? "" : `spec ${index + 1}: `;
}

/** Picks the Spec template for the issue's labels. */
export const selectTemplate = deterministicStep("select-template", (input: SpecInput): WithTemplate => {
  const { config, ...rest } = input;
  return { ...rest, context: { config, template: loadTemplate(templateNameFor(input.issue.labels, config), repoValues(config)) } };
});

/** Fills the specifier's prompt. */
export const buildPrompt = deterministicStep("build-prompt", (input: WithTemplate): WithPrompt => ({
  ...input,
  prompt: loadPrompt("specifier", {
    ...repoValues(input.context.config),
    ISSUE_NUMBER: String(input.issue.number),
    ISSUE_CONTEXT: formatIssue(input.issue),
    TEMPLATE: input.context.template.text,
  }),
}));

/** Runs the specifier. This is the only step that runs a model. */
export const runSpecifier = agenticStep("run-specifier", async (input: WithPrompt, host): Promise<WithOutput> => {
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
export const parseOutput = deterministicStep("parse-output", (input: WithOutput): Parsed => {
  const texts = [...input.output.matchAll(/<spec>([\s\S]*?)<\/spec>/g)].map((match) => (match[1] ?? "").trim());
  const problems = texts.length === 0 ? ["the output has no <spec> block inside <specs>"] : [];
  return { context: input.context, texts, problems };
});

/** Checks each spec against the template and the repository's rules. */
export const validateSpecs = deterministicStep("validate-specs", async (input: Parsed, host): Promise<Validated> => {
  const { config, template } = input.context;
  const drafts: SpecDraft[] = [];
  for (const [index, text] of input.texts.entries()) {
    const label = specLabel(input.texts.length, index);
    const found = await specProblems(text, template.required, config, host.git.revision("HEAD"));
    drafts.push({ text, problems: found.map((problem) => `${label}${problem}`) });
  }
  return { context: input.context, drafts, problems: input.problems };
});

/** Assigns each spec its scope and builds the result. Two specs may not share a scope. */
export const assignScopes = deterministicStep("assign-scopes", (input: Validated): SpecResult => {
  const problems = [...input.problems];
  const specs: ScopedSpec[] = [];
  for (const [index, draft] of input.drafts.entries()) {
    const label = specLabel(input.drafts.length, index);
    problems.push(...draft.problems);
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
