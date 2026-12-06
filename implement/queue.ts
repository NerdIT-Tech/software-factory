// Chooses the next issue for the implementer. Only one implement run goes at a
// time, so the order decides which issue gets the run.

import { isPickable } from "../shared/lifecycle.ts";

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
