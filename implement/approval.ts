// Decides whether a person approved the text that the claim job is about to
// build. A person's queue label is the approval. An edit that is
// newer than that label withdraws it.

import type { IssueEditHistory } from "../shared/host.ts";
import { LABELS } from "../shared/labels.ts";

export type Approval =
  /** A person queued the issue, and nobody edited it since. */
  | { readonly kind: "approved" }
  /** No label that a person added is on record. */
  | { readonly kind: "unqueued" }
  /** Someone edited the issue, or its Parent, after the person's label. */
  | { readonly kind: "edited" };

/** Returns the time of the newest edit in `history`, or undefined when nobody edited. */
function lastEdit(history: IssueEditHistory): number | undefined {
  const times = [...(history.lastEditedAt === undefined ? [] : [history.lastEditedAt]), ...history.renamedAt].map((time) => Date.parse(time));
  return times.length === 0 ? undefined : Math.max(...times);
}

/**
 * Compares the newest edit of the issue, and of its Parent when it has one,
 * with the newest queue label that a person added. A label from a
 * bot, or from an account that is gone, doesn't count. An edit at the same
 * time as the label, or earlier, doesn't block.
 */
export function approvalOf(issue: IssueEditHistory, parent?: IssueEditHistory): Approval {
  const approvals = issue.labelEvents.filter((event) => event.label === LABELS.implement && event.actorType === "User").map((event) => Date.parse(event.at));
  if (approvals.length === 0) return { kind: "unqueued" };
  const approvedAt = Math.max(...approvals);
  const edits = [lastEdit(issue), ...(parent === undefined ? [] : [lastEdit(parent)])].filter((time) => time !== undefined);
  return edits.some((time) => time > approvedAt) ? { kind: "edited" } : { kind: "approved" };
}
