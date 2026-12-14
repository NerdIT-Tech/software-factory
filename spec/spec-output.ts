// Checks the specifier's output before a script writes it to an issue. A bad
// spec costs an implementer run, so the checks are strict and each failure
// names the rule that broke.

import type { RepoConfig, RevisionReader } from "../shared/config.ts";
import { specBaseMarker } from "../shared/relationships.ts";
import { maskCode } from "./markdown-code.ts";
import { parentRequired, storyShapeProblems, type StoryCheck } from "./stories.ts";

function headingsIn(spec: string): string[] {
  return [...spec.matchAll(/^##\s+(.+?)\s*$/gm)].map((match) => (match[1] ?? "").toLowerCase());
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Returns the text of one `##` section, without its heading, or undefined when absent. */
export function sectionOf(spec: string, heading: string): string | undefined {
  const pattern = new RegExp(`^##\\s+${escapeRegExp(heading)}\\s*$`, "im");
  const start = pattern.exec(spec);
  if (start === null) {
    return undefined;
  }
  const rest = spec.slice(start.index + start[0].length);
  const next = /^##\s+/m.exec(rest);
  return (next === null ? rest : rest.slice(0, next.index)).trim();
}

/** Returns the paths that the `## Files` section lists, one per bullet, without backticks. */
export function filesOf(spec: string): string[] {
  const section = sectionOf(spec, "Files") ?? "";
  return section.split("\n").flatMap((line) => {
    const match = /^\s*[-*]\s+`?([^`\s]+)`?/.exec(line);
    return match?.[1] === undefined ? [] : [match[1]];
  });
}

function criteriaOf(spec: string): string[] {
  const section = sectionOf(spec, "Acceptance criteria") ?? "";
  return section.split("\n").flatMap((line) => {
    const match = /^\s*[-*]\s+\[[ xX]\]\s+(\S.*?)\s*$/.exec(line);
    return match?.[1] === undefined ? [] : [match[1]];
  });
}

/**
 * Returns the problems with the "## Acceptance criteria" section of `spec`:
 * it needs checklist items, and they must end with `finals`. Returns none when
 * the spec has no such section, because a missing heading is its own problem.
 */
function criteriaProblems(spec: string, finals: readonly string[]): string[] {
  if (sectionOf(spec, "Acceptance criteria") === undefined) {
    return [];
  }
  const criteria = criteriaOf(spec);
  if (criteria.length === 0) {
    return ['the "## Acceptance criteria" section has no checklist items'];
  }
  const last = criteria.slice(-finals.length);
  if (finals.length > 0 && (last.length !== finals.length || last.some((item, index) => item !== finals[index]))) {
    return [`the last acceptance criteria must be, in order: ${finals.map((item) => `"${item}"`).join(", ")}`];
  }
  return [];
}

/**
 * Returns the problems with each Story's own sections: the Story template's
 * headings, and, once the Parent's scope is known, the final criteria for it.
 */
function storyContentProblems(check: StoryCheck, finals: readonly string[] | undefined): string[] {
  return check.stories.flatMap((story, index) => {
    const present = headingsIn(story.text);
    const missing = check.template.required.filter((heading) => !present.includes(heading.toLowerCase())).map((heading) => `missing the "## ${heading}" section`);
    return [...missing, ...(finals === undefined ? [] : criteriaProblems(story.text, finals))].map((problem) => `story ${index + 1}: ${problem}`);
  });
}

/**
 * Returns each rule that `spec` breaks. An empty list means the spec is usable.
 * `required` lists the spec template's required headings. `base` reads the
 * default branch, for repository rules that depend on what exists. `stories`
 * holds the Stories that the spec nests, when it has any. A Spec with Stories
 * doesn't need the headings that the Story template defines.
 */
export async function specProblems(spec: string, required: readonly string[], config: RepoConfig, base: RevisionReader, stories?: StoryCheck): Promise<string[]> {
  const problems: string[] = [];
  const present = headingsIn(spec);
  for (const heading of stories === undefined || stories.stories.length === 0 ? required : parentRequired(required, stories.template)) {
    if (!present.includes(heading.toLowerCase())) {
      problems.push(`missing the "## ${heading}" section`);
    }
  }
  if (/<\/?spec>/.test(maskCode(spec))) {
    problems.push("the spec still contains a <spec> tag");
  }
  const files = filesOf(spec);
  if (sectionOf(spec, "Files") !== undefined && files.length === 0) {
    problems.push('the "## Files" section lists no paths');
  }
  const scoped = files.length === 0 ? undefined : config.prScope(files);
  if (scoped !== undefined && "error" in scoped) {
    problems.push(`a spec targets exactly one scope, but ${scoped.error}`);
  }
  const scope = scoped !== undefined && "scope" in scoped ? scoped.scope : undefined;
  if (stories !== undefined) {
    problems.push(...storyShapeProblems(stories), ...storyContentProblems(stories, scope === undefined ? undefined : config.spec.finalCriteria(scope)));
  }
  if (scope === undefined) {
    return problems;
  }
  problems.push(...criteriaProblems(spec, config.spec.finalCriteria(scope)));
  const input = { spec, files, scope, base };
  for (const heading of await config.spec.extraSections(input)) {
    if (!present.includes(heading.toLowerCase())) {
      problems.push(`missing the "## ${heading}" section`);
    }
  }
  problems.push(...(await config.spec.extraProblems(input)));
  return problems;
}

const NOTE_SUMMARY = "<summary>The note this spec replaced</summary>";

/**
 * Returns the issue body: an optional hidden line that records the commit the
 * spec was written against, the spec, then the original note under its own
 * heading, collapsed so that it stays out of the way while a person reviews.
 */
export function composeBody(spec: string, originalNote: string, base?: string): string {
  const note = originalNote.trim();
  const body = spec.trim();
  const marker = base === undefined ? "" : `${specBaseMarker(base)}\n`;
  const collapsed = `<details>\n${NOTE_SUMMARY}\n\n${note}\n\n</details>`;
  return `${marker}${note === "" ? body : `${body}\n\n## Original note\n\n${collapsed}`}`;
}

const MARKERS = /^(?:<!-- spec-(?:base|checked): [0-9a-f]{7,40} -->[ \t]*\n?)+/;
/** Only the wrapper that composeBody writes, so a note that is itself a details block survives. */
const COLLAPSED = new RegExp(`^<details>\\n${escapeRegExp(NOTE_SUMMARY)}([\\s\\S]*)</details>$`);

/** Returns the original note from a body that composeBody wrote, or the whole body when it has none. */
export function originalNoteOf(body: string): string {
  const text = body.trimStart().replace(MARKERS, "");
  const marker = /^##\s+Original note\s*$/im.exec(text);
  if (marker === null) {
    return text.trim();
  }
  const note = text.slice(marker.index + marker[0].length).trim();
  return (COLLAPSED.exec(note)?.[1] ?? note).trim();
}
