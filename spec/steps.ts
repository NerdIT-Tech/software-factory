// The steps of the spec flow's agent job. specAgent (jobs.ts) composes them
// into two step groups: prepare the prompt, then run the specifier and check
// what it wrote.

import { join } from "node:path";
import type { RepoConfig } from "../shared/config.ts";
import { formatIssue, type Issue } from "../shared/issue.ts";
import { loadPrompt, repoValues } from "../shared/prompt.ts";
import { agentRequest } from "../shared/runner.ts";
import { agenticStep, deterministicStep } from "../shared/step.ts";
import { parseSpecBlocks, type BlockedBy, type SpecBlock, type Story } from "./blocked-by.ts";
import { filesOf, specProblems } from "./spec-output.ts";
import { loadTemplate, templateNameFor, type SpecTemplate } from "./spec-template.ts";
import { STORY_TEMPLATE } from "./stories.ts";

export type { Story } from "./blocked-by.ts";

/** One spec, the one scope it targets, and the Dependencies it declares with `blocked-by`. */
export interface ScopedSpec {
  readonly text: string;
  readonly scope: string;
  /** Empty lists when the spec declares no Dependencies. */
  readonly blockedBy: BlockedBy;
  /** The Issue type that the spec names, checked against the config. The first spec's type is set on an issue that has none. */
  readonly issueType?: string;
  /** The Stories that the spec splits into, or none. Each opens as a sub-issue of this spec's issue. */
  readonly stories: readonly Story[];
}

/** A usage limit that stopped the specifier. The result travels between jobs as JSON, so the time is an ISO string. */
export interface UsageLimit {
  /** When the limit resets, as an ISO string. Absent when the message names no time. */
  readonly resetsAt?: string;
}

/** What the agent job returns: the problems found, and the specs when there are none. */
export interface SpecResult {
  readonly ok: boolean;
  readonly problems: readonly string[];
  /** Set when the specifier hit a usage limit. The result is not a failed run, and `problems` is empty. */
  readonly limit?: UsageLimit;
  /** The specs, one per scope, when the agent produced usable ones. The first one replaces the issue. */
  readonly specs?: readonly ScopedSpec[];
}

/** The issue to write a spec for, with the repository's config. */
export interface SpecRequest {
  readonly config: RepoConfig;
  readonly issue: Issue;
  /** This issue's links and the other open issues, from the fetch job. */
  readonly relatedIssues: string;
  /** The run directory, outside the checkout (R-FACTORY-006). */
  readonly runDir: string;
  readonly cwd?: string;
}

/** What each step after template selection needs: the repository's config and the chosen template. */
interface SpecContext {
  readonly config: RepoConfig;
  readonly template: SpecTemplate;
}

/** The base of each type after template selection: it carries the context from step to step. */
interface WithSpecContext {
  readonly context: SpecContext;
}

/** The request after `selectTemplate`: the issue and the chosen template. */
export interface TemplatedRequest extends WithSpecContext {
  readonly issue: Issue;
  readonly relatedIssues: string;
  readonly runDir: string;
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

/** The `<spec>` blocks that `parseOutput` found in the output. */
export interface ParsedSpecs extends WithSpecContext {
  readonly specs: readonly SpecBlock[];
  /**
   * The problems of the output as a whole, such as an output with no spec.
   * A step group doesn't stop early, so a normal failure travels to
   * `assignScopes` in this list. No step between has to check for it.
   */
  readonly problems: readonly string[];
}

/** One spec that the specifier wrote, with the problems found in it. `assignScopes` adds each spec's label. */
interface SpecDraft extends SpecBlock {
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

/** The Issue type names that the config's `commitTypes` and `spec.templates` rules key on (R-FACTORY-004). */
function issueTypeNames(config: RepoConfig): string[] {
  return [...config.commitTypes, ...config.spec.templates].map(([name]) => name);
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
    INPUT_DIR: join(input.runDir, "input"),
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
      workspace: {
        dir: input.runDir,
        inputs: { "issue.md": formatIssue(input.issue), "related-issues.md": input.relatedIssues, "template.md": input.context.template.text },
      },
      ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
    }),
    "specs",
  );
  return { context: input.context, output: run.output };
});

/** Returns each `<spec>` block inside the specifier's `<specs>` output, with the Dependencies it declares. */
export const parseOutput = deterministicStep("parse-output", (input: SpecifierOutput): ParsedSpecs => {
  const { blocks, problems } = parseSpecBlocks(input.output);
  return { context: input.context, specs: blocks, problems: blocks.length === 0 ? ["the output has no <spec> block inside <specs>"] : problems };
});

/** Checks each spec against the template and the repository's rules. */
export const validateSpecs = deterministicStep("validate-specs", async (input: ParsedSpecs, host): Promise<CheckedSpecs> => {
  const { config, template } = input.context;
  const drafts: SpecDraft[] = [];
  // The Story template is a fixed file, so it loads only when a spec has Stories.
  const storyTemplate = input.specs.some((spec) => spec.stories.length > 0) ? loadTemplate(STORY_TEMPLATE, repoValues(config)) : undefined;
  for (const [index, spec] of input.specs.entries()) {
    const stories = storyTemplate === undefined || spec.stories.length === 0 ? undefined : { stories: spec.stories, template: storyTemplate, parent: template.name };
    const problems = await specProblems(spec.text, template.required, config, host.git.revision("HEAD"), stories);
    if (spec.issueType !== undefined && !issueTypeNames(config).includes(spec.issueType)) {
      problems.push(`the type attribute names "${spec.issueType}", which no key of commitTypes or spec.templates names`);
    }
    if (index > 0 && spec.issueType !== undefined) {
      problems.push("the type attribute belongs on the first spec tag only");
    }
    drafts.push({ ...spec, problems });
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
      specs.push({ text: draft.text, scope: scoped.scope, blockedBy: draft.blockedBy, stories: draft.stories, ...(draft.issueType === undefined ? {} : { issueType: draft.issueType }) });
    }
  }
  return problems.length === 0 ? { ok: true, problems, specs } : { ok: false, problems };
});
