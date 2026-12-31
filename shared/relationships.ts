// The one shared reading of an issue's Dependencies and sub-issue links
// (R-FACTORY-005). The claim job, the next job, and the pr-review prepare job
// all call relationshipState, so they never disagree about an issue.

import type { Blocker, FactoryHost, LinkedIssue, UnreadableBlocker } from "./host.ts";

/** The hidden line at the start of a Story's body. specApply writes it on each Story it opens. */
export const STORY_MARKER = "<!-- spec-story -->";

/** The hidden lines that the spec stage writes at the start of a body. */
const LEADING_MARKERS = /^(?:<!-- spec-[a-z]+(?:: [0-9a-f]{7,40})? -->[ \t]*\n?)*/;
const SPEC_BASE = /<!-- spec-base: [0-9a-f]{7,40} -->/;

/** Returns the hidden line that records the commit a Spec was written against. isSpecBody reads it back. */
export function specBaseMarker(base: string): string {
  return `<!-- spec-base: ${base} -->`;
}

/** Returns the hidden lines that the spec stage wrote at the start of `body`, or "" when it has none. */
function leadingMarkers(body: string): string {
  return LEADING_MARKERS.exec(body.trimStart())?.[0] ?? "";
}

/** Reports whether `body` is a Spec: it carries the `spec-base` marker among its leading markers. */
export function isSpecBody(body: string): boolean {
  return SPEC_BASE.test(leadingMarkers(body));
}

/** Reports whether `body` carries the Story marker among its leading markers. */
function hasStoryMarker(body: string): boolean {
  return leadingMarkers(body).includes(STORY_MARKER);
}

/** A Blocker that will never clear: it closed for a reason other than completed, or the factory can't read it. */
export type BrokenBlocker = UnreadableBlocker | (LinkedIssue & { readonly state: "closed" });

/**
 * An issue's relationship state. Only one applies, checked in this order:
 *
 * - `parent`: the issue's body is a Spec, it isn't itself a Story, and it has at least one Story. No one implements it directly.
 * - `broken`: a Blocker closed as anything but completed, or can't be read. Lists each such Blocker.
 * - `waiting`: a Blocker is still open. Lists the open Blockers.
 * - `story`: the issue is a Story with no uncleared Blocker.
 * - `none`: none of these.
 *
 * A Story's Blockers are its own plus its Parent's, and `broken` and `waiting`
 * name the Parent when the issue is a Story.
 */
export type RelationshipState =
  | { readonly kind: "none" }
  | { readonly kind: "parent"; readonly stories: readonly LinkedIssue[] }
  | { readonly kind: "broken"; readonly blockers: readonly BrokenBlocker[]; readonly parent: LinkedIssue | undefined }
  | { readonly kind: "waiting"; readonly blockers: readonly LinkedIssue[]; readonly parent: LinkedIssue | undefined }
  | { readonly kind: "story"; readonly parent: LinkedIssue };

/**
 * Returns the Stories of issue `number`, open or closed: its direct
 * sub-issues in this repository that carry the Story marker. The factory
 * ignores every other sub-issue link (R-FACTORY-005). Throws when the read fails.
 */
export async function storiesOf(host: FactoryHost, number: number): Promise<LinkedIssue[]> {
  return (await host.issues.subIssues(number)).filter((sub) => isInRepository(host, sub) && hasStoryMarker(sub.body));
}

/** Returns the relationship state of issue `number`. Throws when any read fails, so the job fails. */
export async function relationshipState(host: FactoryHost, number: number): Promise<RelationshipState> {
  const issue = await host.issues.view(number);

  if (canBeParent(issue.body)) {
    const stories = await storiesOf(host, number);
    if (stories.length > 0) return { kind: "parent", stories };
  }

  const parentLink = hasStoryMarker(issue.body) ? await host.issues.parent(number) : undefined;
  const parent = parentLink !== undefined && isInRepository(host, parentLink) && canBeParent(parentLink.body) ? parentLink : undefined;

  const blockers = dedupe([...(await host.issues.blockedBy(number)), ...(parent === undefined ? [] : await host.issues.blockedBy(parent.number))]);
  const broken = blockers.filter(isBroken);
  if (broken.length > 0) return { kind: "broken", blockers: broken, parent };
  const open = blockers.filter((blocker): blocker is LinkedIssue => blocker.state === "open");
  if (open.length > 0) return { kind: "waiting", blockers: open, parent };
  return parent === undefined ? { kind: "none" } : { kind: "story", parent };
}

/** Reports whether an issue with this body can have Stories. Only one level counts: a Parent's body is a Spec, and a Story is never a Parent (R-FACTORY-005). */
export function canBeParent(body: string): boolean {
  return isSpecBody(body) && !hasStoryMarker(body);
}

/** Reports whether `issue` lives in the host's repository. GitHub ignores case in "owner/name". */
export function isInRepository(host: FactoryHost, issue: LinkedIssue): boolean {
  return issue.repository.toLowerCase() === host.repository.toLowerCase();
}

/** How a Blocker stands: still open, cleared, or a Broken dependency. */
export type BlockerState = "open" | "cleared" | "broken";

/** How each Blocker state reads in text that the factory writes. */
export const BLOCKER_STATE_TEXT: Readonly<Record<BlockerState, string>> = { open: "open", cleared: "cleared", broken: "Broken dependency" };

/** A Blocker clears only when it closes as completed (R-FACTORY-005). Any other close, or a Blocker the factory can't read, is broken. */
export function blockerState(blocker: Blocker): BlockerState {
  if (blocker.state === "open") return "open";
  return blocker.state === "closed" && blocker.closeReason === "completed" ? "cleared" : "broken";
}

function isBroken(blocker: Blocker): blocker is BrokenBlocker {
  return blockerState(blocker) === "broken";
}

/** Drops a Blocker that the Story and its Parent share. Unreadable Blockers can't be told apart, so all stay. */
function dedupe(blockers: readonly Blocker[]): Blocker[] {
  const seen = new Set<string>();
  return blockers.filter((blocker) => {
    if (blocker.state === "unreadable") return true;
    const key = `${blocker.repository}#${blocker.number}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
