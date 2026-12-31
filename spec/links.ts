// Writes the Dependencies that a spec run produces. Only specApply calls it,
// and it only adds links (R-FACTORY-005).

import type { CloseReason, FactoryHost } from "../shared/host.ts";
import { specMessage } from "./messages.ts";
import { BLOCKER_STATE_TEXT, blockerState } from "../shared/relationships.ts";
import type { BlockedBy } from "./blocked-by.ts";
import { errorText } from "../shared/error-text.ts";

/**
 * One Dependency to add: `issue` waits for `blocker`. A declared link names an
 * existing `#N` issue that the specifier chose, so it's checked before it's written.
 */
export interface Link {
  readonly issue: number;
  readonly blocker: number;
  readonly declared: boolean;
}

/**
 * Returns the links that a run's Specs need. `specs` holds each Spec's
 * declared Dependencies in output order, and `opened` holds the issue opened
 * for each extra Spec, so Spec k + 1 is `opened[k]` and Spec 1 is the origin.
 * A split is a star: each extra Spec waits for the origin.
 */
export function planLinks(origin: number, specs: readonly { readonly blockedBy: BlockedBy }[], opened: readonly number[]): Link[] {
  const numberOf = (index: number): number => {
    if (index === 0) return origin;
    const number = opened[index - 1];
    if (number === undefined) throw new Error(`spec ${index + 1} has no opened issue`);
    return number;
  };
  return specs.flatMap((spec, index) => {
    const own = numberOf(index);
    const siblings = index === 0 ? [] : [0, ...spec.blockedBy.specIndexes];
    return [
      ...siblings.map((sibling) => ({ issue: own, blocker: numberOf(sibling), declared: false })),
      ...spec.blockedBy.issues.map((blocker) => ({ issue: own, blocker, declared: true })),
    ];
  });
}

/**
 * Returns the links that a Spec's Stories need. `numbers` holds the issue of
 * each Story in order. A bare position in `blocked-by` is a sibling Story, which
 * this run opened or reused, so it needs no check. A `#N` is an existing issue
 * that the specifier chose, so it's checked like any declared link.
 */
export function planStoryLinks(stories: readonly { readonly blockedBy: BlockedBy }[], numbers: readonly number[]): Link[] {
  const numberOf = (index: number): number => {
    const number = numbers[index];
    if (number === undefined) throw new Error(`story ${index + 1} has no opened issue`);
    return number;
  };
  return stories.flatMap((story, index) => [
    ...story.blockedBy.specIndexes.map((sibling) => ({ issue: numberOf(index), blocker: numberOf(sibling), declared: false })),
    ...story.blockedBy.issues.map((blocker) => ({ issue: numberOf(index), blocker, declared: true })),
  ]);
}

/** Returns how a closed Blocker closed, as a phrase that follows "it closed". */
function closedAs(reason: CloseReason): string {
  switch (reason) {
    case "completed":
      return specMessage("links.closed.completed");
    case "not_planned":
      return specMessage("links.closed.notPlanned");
    case "duplicate":
      return specMessage("links.closed.duplicate");
    case "other":
      return specMessage("links.closed.other");
  }
}

/** Returns why a link is skipped, or undefined when it may be written. Only a declared link is checked. Throws when the Blocker read fails. */
async function skipReason(host: FactoryHost, link: Link): Promise<string | undefined> {
  if (!link.declared) return undefined;
  if (link.blocker === link.issue) return specMessage("links.self");
  const blocker = await host.issues.find(link.blocker);
  if (blocker === undefined) return specMessage("links.missing", { blocker: link.blocker });
  switch (blockerState(blocker)) {
    case "open":
      return undefined;
    case "cleared":
      return specMessage("links.cleared", { blocker: link.blocker, state: BLOCKER_STATE_TEXT.cleared });
    case "broken":
      return specMessage("links.broken", { blocker: link.blocker, state: BLOCKER_STATE_TEXT.broken, how: closedAs(blocker.closeReason ?? "other") });
  }
}

/**
 * Adds each link that the issue doesn't already have, once. Returns one line
 * for each link that it skipped or failed to write, with the reason. A failed
 * read or write never throws: the Spec and the issues stay (R-FACTORY-005).
 */
export async function writeLinks(host: FactoryHost, links: readonly Link[]): Promise<string[]> {
  const notes: string[] = [];
  const seen = new Set<string>();
  for (const link of links) {
    const key = `${link.issue}<${link.blocker}`;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const reason = await skipReason(host, link);
      if (reason !== undefined) {
        notes.push(specMessage("links.skipped", { issue: link.issue, blocker: link.blocker, reason }));
        continue;
      }
      const existing = await host.issues.blockedBy(link.issue);
      if (existing.some((blocker) => blocker.state !== "unreadable" && blocker.number === link.blocker)) continue;
      await host.issues.addBlockedBy(link.issue, link.blocker);
    } catch (error) {
      notes.push(specMessage("links.failed", { issue: link.issue, blocker: link.blocker, reason: errorText(error) }));
    }
  }
  return notes;
}
