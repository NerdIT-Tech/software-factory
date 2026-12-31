// Stories: the pieces that a Spec too big for one pull request splits into.
// The parser reads them (blocked-by.ts), the spec check validates them, and
// specApply opens each one as a sub-issue of the Parent (R-FACTORY-005).

import type { FactoryHost } from "../shared/host.ts";
import { LABELS, scopeLabel } from "../shared/labels.ts";
import { specMessage } from "./messages.ts";
import { STORY_MARKER, specBaseMarker, storiesOf } from "../shared/relationships.ts";
import { siblingProblems, type Story } from "./blocked-by.ts";
import { planStoryLinks, type Link } from "./links.ts";
import type { SpecTemplate } from "./spec-template.ts";
import { errorText } from "../shared/error-text.ts";

/** The only Spec template that may have Stories. */
const STORY_PARENT_TEMPLATE = "full";

/** The fixed Story template, a file under `prompts/spec-templates/`. The Repository config can't replace it. */
export const STORY_TEMPLATE = "story";

/** What the spec check needs to validate the Stories of one Spec. */
export interface StoryCheck {
  readonly stories: readonly Story[];
  /** The Story template, which the caller loads. */
  readonly template: SpecTemplate;
  /** The name of the template that the Parent uses. */
  readonly parent: string;
}

/** Returns the Parent's required headings: the template's, minus the headings that the Story template defines, matched by exact text. */
export function parentRequired(required: readonly string[], storyTemplate: SpecTemplate): string[] {
  return required.filter((heading) => !storyTemplate.required.includes(heading));
}

/**
 * Returns the problems with the shape of a Spec's Stories: how many, which
 * template, their titles, and their sibling references. A Spec with no Story
 * has none.
 */
export function storyShapeProblems(check: StoryCheck): string[] {
  const { stories } = check;
  if (stories.length === 0) {
    return [];
  }
  const problems: string[] = [];
  if (stories.length === 1) {
    problems.push(specMessage("stories.single"));
  }
  if (check.parent !== STORY_PARENT_TEMPLATE) {
    problems.push(specMessage("stories.template", { parent: STORY_PARENT_TEMPLATE, used: check.parent }));
  }
  const firstWith = new Map<string, number>();
  for (const [index, story] of stories.entries()) {
    if (story.title === "") {
      problems.push(specMessage("stories.emptyTitle", { position: index + 1 }));
      continue;
    }
    const first = firstWith.get(story.title);
    if (first === undefined) {
      firstWith.set(story.title, index + 1);
    } else {
      problems.push(specMessage("stories.repeatTitle", { position: index + 1, first, title: story.title }));
    }
  }
  return [...problems, ...siblingProblems(stories, "story")];
}

/** The issue that holds a Spec, and what each of its Stories inherits. */
export interface StoryParent {
  readonly number: number;
  readonly title: string;
  readonly scope: string;
  readonly issueType: string | undefined;
}

/** Returns a Story's issue body: the `spec-base` marker when known, the Story marker, then the Story's sections. */
function storyBody(story: Story, base: string | undefined): string {
  return `${base === undefined ? "" : `${specBaseMarker(base)}\n`}${STORY_MARKER}\n${story.text.trim()}`;
}

/**
 * Opens each Story of a Spec as a sub-issue of its Parent, or rewrites the
 * Parent's sub-issue that carries the Story marker and has the same title. A
 * rewrite leaves the labels alone. Returns the issue of each Story in order,
 * the `blocked-by` links that the Stories need, and a line for each sub-issue
 * link that failed to write. It only adds links (R-FACTORY-005).
 */
export async function openStories(host: FactoryHost, parent: StoryParent, stories: readonly Story[], base: string | undefined): Promise<{ numbers: number[]; links: Link[]; notes: string[] }> {
  const numbers: number[] = [];
  const notes: string[] = [];
  if (stories.length === 0) {
    return { numbers, links: [], notes };
  }
  const existing = await storiesOf(host, parent.number);
  for (const story of stories) {
    const title = specMessage("stories.title", { parent: parent.title, story: story.title });
    const body = storyBody(story, base);
    const found = existing.find((other) => other.title === title);
    if (found !== undefined) {
      if (found.body !== body) {
        await host.issues.setBody(found.number, body);
      }
      numbers.push(found.number);
      continue;
    }
    const number = await host.issues.create({ title, body, labels: [LABELS.candidate, scopeLabel(parent.scope)], issueType: parent.issueType });
    numbers.push(number);
    try {
      await host.issues.addSubIssue(parent.number, number);
    } catch (error) {
      notes.push(specMessage("stories.linkFailed", { number, parent: parent.number, reason: errorText(error) }));
    }
  }
  return { numbers, links: planStoryLinks(stories, numbers), notes };
}
