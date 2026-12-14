// Chooses the next issue for the implementer. Only one implement run goes at a
// time, so the order decides which issue gets the run.

import type { FactoryHost, LinkedIssue } from "../shared/host.ts";
import { isPickable } from "../shared/lifecycle.ts";
import { relationshipState, type RelationshipState } from "../shared/relationships.ts";

export interface QueueIssue {
  readonly number: number;
  readonly labels: readonly string[];
  /** ISO 8601 creation time. */
  readonly createdAt: string;
}

/** Returns the rank of the most urgent priority label in `labels`. Lower sorts first. */
function priorityRank(labels: readonly string[], priorityLabels: readonly string[]): number {
  const rank = priorityLabels.findIndex((name) => labels.includes(name));
  return rank === -1 ? priorityLabels.length : rank;
}

/** Returns the issues the implementer may pick: by priority label, then oldest first, then issue number. */
export function pickable<T extends QueueIssue>(issues: readonly T[], priorityLabels: readonly string[]): T[] {
  return issues
    .filter((issue) => isPickable(issue.labels))
    .sort(
      (a, b) =>
        priorityRank(a.labels, priorityLabels) - priorityRank(b.labels, priorityLabels) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.number - b.number,
    );
}

/** A pickable issue that the claim job would pick or refuse, with its relationship state. */
export interface ActionableIssue<T extends QueueIssue> {
  readonly issue: T;
  readonly state: Exclude<RelationshipState, { readonly kind: "waiting" }>;
}

/** A pickable issue that the queue skips, with the Blockers that are still open and its Parent. */
export interface WaitingIssue {
  readonly number: number;
  readonly blockers: readonly LinkedIssue[];
  /** The issue's Parent, or `undefined` when the issue isn't a Story. */
  readonly parent: LinkedIssue | undefined;
}

export interface ClaimQueue<T extends QueueIssue> {
  /** The issues to pick or refuse, in queue order. */
  readonly actionable: readonly ActionableIssue<T>[];
  /** The Waiting issues that the queue left out, in queue order. */
  readonly waiting: readonly WaitingIssue[];
}

/**
 * Reads each pickable issue's relationship state and splits the queue into the
 * issues to pick or refuse and the Waiting issues to skip. The claim job and the
 * next job both call it, so they never disagree (R-FACTORY-005). Throws when a read fails.
 */
export async function claimQueue<T extends QueueIssue>(host: FactoryHost, issues: readonly T[], priorityLabels: readonly string[]): Promise<ClaimQueue<T>> {
  const actionable: ActionableIssue<T>[] = [];
  const waiting: WaitingIssue[] = [];
  for (const issue of pickable(issues, priorityLabels)) {
    const state = await relationshipState(host, issue.number);
    if (state.kind === "waiting") {
      waiting.push({ number: issue.number, blockers: state.blockers, parent: state.parent });
    } else {
      actionable.push({ issue, state });
    }
  }
  return { actionable, waiting };
}
