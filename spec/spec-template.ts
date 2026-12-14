// Spec templates: the set and order of sections that a spec has. A rule in
// the Repository config picks one from the issue's Issue type (R-FACTORY-004).
// Each template is one markdown file, which both the specifier's prompt and the
// spec check read, so the headings are defined in one place.

import { readFileSync } from "node:fs";
import type { RepoConfig } from "../shared/config.ts";
import { ruleFor } from "../shared/issue.ts";
import { promptPath, render } from "../shared/prompt.ts";

/** The template for an issue that no rule matches. */
export const DEFAULT_TEMPLATE = "full";

/** The placeholders a template may use. */
export const TEMPLATE_ARGS = ["FINAL_CRITERIA", "BREAKING"] as const;

const OPTIONAL = /\s*\(optional\)$/i;

export interface SpecTemplate {
  /** The template's file name, without `.md`. */
  readonly name: string;
  /** The template's text, filled, for the specifier's prompt. */
  readonly text: string;
  /** The headings a spec must have. A heading marked "(optional)" isn't one of them. */
  readonly required: readonly string[];
}

export function templatePath(name: string): string {
  return promptPath(`spec-templates/${name}`);
}

/** Returns the template name for an issue's Issue type. The first rule that matches wins. */
export function templateNameFor(issueType: string | undefined, config: RepoConfig): string {
  return ruleFor(config.spec.templates, issueType) ?? DEFAULT_TEMPLATE;
}

/** Reads a template and fills its placeholders. `values` may hold other keys, which it ignores. */
export function loadTemplate(name: string, values: Readonly<Record<(typeof TEMPLATE_ARGS)[number], string>>): SpecTemplate {
  const raw = readFileSync(templatePath(name), "utf8");
  const headings = [...raw.matchAll(/^###\s+(.+?)\s*$/gm)].map((match) => match[1] ?? "");
  return {
    name,
    text: render(raw, Object.fromEntries(TEMPLATE_ARGS.map((key) => [key, values[key]]))).trim(),
    required: headings.filter((heading) => !OPTIONAL.test(heading)),
  };
}
