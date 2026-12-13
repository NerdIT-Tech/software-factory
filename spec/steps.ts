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

export interface WithTemplate extends SpecInput {
  readonly template: SpecTemplate;
}

export interface WithPrompt extends WithTemplate {
  readonly prompt: string;
}

export interface WithOutput {
  readonly config: RepoConfig;
  readonly template: SpecTemplate;
  readonly output: string;
}

export interface Parsed {
  readonly config: RepoConfig;
  readonly template: SpecTemplate;
  readonly texts: readonly string[];
  /** Set when the output has no spec. `texts` is then empty, and `assignScopes` returns this result. */
  readonly failed?: SpecResult;
}

export interface Validated extends Parsed {
  /** The problems of each spec, in the order of `texts`, each already prefixed with its spec number. */
  readonly problems: readonly (readonly string[])[];
}

/** The label that tells one spec from the others in a problem message. Empty when there is only one spec. */
function specLabel(count: number, index: number): string {
  return count === 1 ? "" : `spec ${index + 1}: `;
}

/** Picks the Spec template for the issue's labels. */
export const selectTemplate = deterministicStep("select-template", (input: SpecInput): WithTemplate => ({
  ...input,
  template: loadTemplate(templateNameFor(input.issue.labels, input.config), repoValues(input.config)),
}));

/** Fills the specifier's prompt. */
export const buildPrompt = deterministicStep("build-prompt", (input: WithTemplate): WithPrompt => ({
  ...input,
  prompt: loadPrompt("specifier", {
    ...repoValues(input.config),
    ISSUE_NUMBER: String(input.issue.number),
    ISSUE_CONTEXT: formatIssue(input.issue),
    TEMPLATE: input.template.text,
  }),
}));

/** Runs the specifier. This is the only step that runs a model. */
export const runSpecifier = agenticStep("run-specifier", async (input: WithPrompt, host): Promise<WithOutput> => {
  const run = await host.agent.runForText(
    agentRequest(input.config, {
      role: "specifier",
      access: "read-only",
      prompt: input.prompt,
      name: `spec-${input.issue.number}`,
      ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
    }),
    "specs",
  );
  return { config: input.config, template: input.template, output: run.output };
});

/** Returns the text of each `<spec>` block inside the specifier's `<specs>` output. */
export const parseOutput = deterministicStep("parse-output", (input: WithOutput): Parsed => {
  const texts = [...input.output.matchAll(/<spec>([\s\S]*?)<\/spec>/g)].map((match) => (match[1] ?? "").trim());
  const { config, template } = input;
  if (texts.length === 0) {
    return { config, template, texts, failed: { ok: false, problems: ["the output has no <spec> block inside <specs>"] } };
  }
  return { config, template, texts };
});

/** Checks each spec against the template and the repository's rules. */
export const validateSpecs = deterministicStep("validate-specs", async (input: Parsed, host): Promise<Validated> => {
  // A failed parse leaves no texts, so this loop has nothing to check.
  const problems: string[][] = [];
  for (const [index, text] of input.texts.entries()) {
    const label = specLabel(input.texts.length, index);
    const found = await specProblems(text, input.template.required, input.config, host.git.revision("HEAD"));
    problems.push(found.map((problem) => `${label}${problem}`));
  }
  return { ...input, problems };
});

/** Assigns each spec its scope and builds the result. Two specs may not share a scope. */
export const assignScopes = deterministicStep("assign-scopes", (input: Validated): SpecResult => {
  if (input.failed !== undefined) return input.failed;
  const problems: string[] = [];
  const specs: ScopedSpec[] = [];
  for (const [index, text] of input.texts.entries()) {
    const label = specLabel(input.texts.length, index);
    problems.push(...(input.problems[index] ?? []));
    const scoped = input.config.prScope(filesOf(text));
    if ("scope" in scoped) {
      if (specs.some((spec) => spec.scope === scoped.scope)) {
        problems.push(`${label}another spec already targets the scope ${scoped.scope}; write one spec per scope`);
      }
      specs.push({ text, scope: scoped.scope });
    }
  }
  return problems.length === 0 ? { ok: true, problems, specs } : { ok: false, problems };
});
