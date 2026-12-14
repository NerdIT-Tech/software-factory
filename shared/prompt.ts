// Loads a role's prompt and fills its placeholders.
//
// Rendering runs in one pass, so a placeholder-shaped string inside a value
// (for example, an issue body that contains the text {{BRANCH}}) stays as
// written. A missing or unknown value throws, so a typo fails loudly and never
// reaches the agent as literal braces.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RepoConfig } from "./config.ts";
import { WORKFLOWS_GLOB } from "./protected.ts";

/** The placeholders each prompt may use. The tests hold each prompt file to its list. */
export const PROMPT_ARGS = {
  specifier: ["ISSUE_NUMBER", "INPUT_DIR", "STANDARDS", "TESTING", "SPEC_RULES", "STORY_TEMPLATE"],
  implementer: ["ISSUE_NUMBER", "INPUT_DIR", "BRANCH", "NOTES_FILE", "STANDARDS", "TESTING", "BREAKING", "VERIFY", "NEVER_EDIT"],
  reviewer: ["PR_NUMBER", "INPUT_DIR", "DIFF_FILE", "HEAD_DIR", "STANDARDS", "DOOR"],
  addresser: ["PR_NUMBER", "BRANCH", "HEAD_DIR", "INPUT_DIR", "ROUND_TRAILER", "STANDARDS", "VERIFY", "NEVER_EDIT"],
} as const;
export type PromptName = keyof typeof PROMPT_ARGS;

const PROMPTS_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), "..", "prompts");

const PLACEHOLDER = /\{\{([A-Z][A-Z0-9_]*)\}\}/g;

export function promptPath(name: string): string {
  return join(PROMPTS_DIRECTORY, `${name}.md`);
}

/** Returns the distinct placeholder names in `text`, in order of first use. */
export function placeholdersIn(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(PLACEHOLDER)) {
    const name = match[1];
    if (name !== undefined && !names.includes(name)) {
      names.push(name);
    }
  }
  return names;
}

/** Fills every placeholder in `template`. Throws when `values` lacks one or has an extra. */
export function render(template: string, values: Readonly<Record<string, string>>): string {
  const needed = placeholdersIn(template);
  const missing = needed.filter((name) => values[name] === undefined);
  if (missing.length > 0) {
    throw new Error(`prompt needs a value for: ${missing.join(", ")}`);
  }
  const extra = Object.keys(values).filter((name) => !needed.includes(name));
  if (extra.length > 0) {
    throw new Error(`prompt has no placeholder for: ${extra.join(", ")}`);
  }
  return template.replace(PLACEHOLDER, (_whole, name: string) => values[name] ?? "");
}

/** Reads a role's prompt and fills it. `values` must cover the prompt's declared placeholders; other keys are ignored. */
export function loadPrompt<N extends PromptName>(name: N, values: Readonly<Record<(typeof PROMPT_ARGS)[N][number], string>>): string {
  const all: Readonly<Record<string, string>> = values;
  const declared: readonly string[] = PROMPT_ARGS[name];
  // Callers may pass the shared repository values; keep only this prompt's own.
  const picked = Object.fromEntries(declared.flatMap((key) => (all[key] === undefined ? [] : [[key, all[key]]])));
  return render(withoutFrontmatter(readFileSync(promptPath(name), "utf8")), picked);
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;

/** The text of a Role contract after its frontmatter, which only the factory reads. */
export function withoutFrontmatter(text: string): string {
  return text.replace(FRONTMATTER, "").replace(/^\n+/, "");
}

/** The Skills that a Role contract names in its `skills:` frontmatter, as `<plugin>:<skill>` (R-FACTORY-006). */
export function contractSkills(name: PromptName): string[] {
  return skillsIn(readFileSync(promptPath(name), "utf8"));
}

export function skillsIn(text: string): string[] {
  return frontmatterList(text, "skills");
}

/** The Skills that a Role contract's `requires:` frontmatter says every run must load (R-FACTORY-006). */
export function contractRequiredSkills(name: PromptName): string[] {
  return requiredSkillsIn(readFileSync(promptPath(name), "utf8"));
}

export function requiredSkillsIn(text: string): string[] {
  return frontmatterList(text, "requires");
}

function frontmatterList(text: string, key: "skills" | "requires"): string[] {
  const frontmatter = FRONTMATTER.exec(text)?.[1] ?? "";
  const block = new RegExp(`^${key}:\\n((?:  - .*\\n?)*)`, "m").exec(frontmatter)?.[1] ?? "";
  return block.split("\n").flatMap((line) => {
    const item = /^  - (\S+)$/.exec(line)?.[1];
    return item === undefined ? [] : [item];
  });
}

const bullets = (items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");

/** The repository text that the prompts share, from the repository config. */
export function repoValues(config: RepoConfig) {
  const FINAL_CRITERIA = bullets(config.spec.finalCriteria("<scope>").map((item) => `[ ] ${item}`));
  const BREAKING = config.promptContext.breaking;
  // The Story template is fixed, so it is read here and filled the way a Spec template is.
  const STORY_TEMPLATE = render(readFileSync(promptPath("spec-templates/story"), "utf8"), { FINAL_CRITERIA, BREAKING }).trim();
  return {
    STANDARDS: config.promptContext.standards,
    TESTING: config.promptContext.testing,
    BREAKING,
    DOOR: config.promptContext.door,
    SPEC_RULES: config.promptContext.specRules,
    VERIFY: bullets(config.verifyCommands.map((command) => `\`${command}\``)),
    NEVER_EDIT: bullets([WORKFLOWS_GLOB, ...config.tiers.neverEdit].map((entry) => `\`${entry}\``)),
    FINAL_CRITERIA,
    STORY_TEMPLATE,
  };
}
