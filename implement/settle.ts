// The settle job: closes each Parent whose Stories are all closed. A deterministic
// job (R-FACTORY-003): it holds no model credential and needs `issues: write`.

import type { CloseReason, FactoryHost, LinkedIssue } from "../shared/host.ts";
import { applyEvent } from "../shared/issue.ts";
import { LABELS } from "../shared/labels.ts";
import { plan, type IssueEvent } from "../shared/lifecycle.ts";
import { canBeParent, relationshipState } from "../shared/relationships.ts";

const CLOSE_TEXT: Readonly<Record<CloseReason, string>> = {
  completed: "completed",
  not_planned: "not planned",
  duplicate: "duplicate",
  other: "closed with no reason",
};

/**
 * Settles each open Parent whose Stories are all closed. Returns what it did, for the log.
 * It never reopens a Parent, so a second run changes nothing. Throws when a read fails.
 */
export async function settleParents(host: FactoryHost): Promise<string> {
  const numbers = new Set<number>();
  for (const label of [LABELS.candidate, LABELS.blocked]) {
    for (const issue of await host.issues.list(label)) {
      // Most issues can't be a Parent, so skip them before the reads that each issue costs.
      if (canBeParent(issue.body)) numbers.add(issue.number);
    }
  }
  const settled: string[] = [];
  for (const number of [...numbers].sort((a, b) => a - b)) {
    // `list` can return closed issues, and `view` drops the state, so read it here.
    if ((await host.issues.find(number))?.state !== "open") continue;
    const relationship = await relationshipState(host, number);
    if (relationship.kind !== "parent" || relationship.stories.some((story) => story.state === "open")) continue;
    const done = relationship.stories.some((story) => story.closeReason === "completed");
    if (done) {
      // Close first: a closed Parent is skipped, so a retry posts no second comment. A crash
      // after the close leaves the Parent closed with no comment. A crash before the move leaves
      // the Candidate or Blocked label too, and no retry repairs either.
      await host.issues.close(number);
      await moveParent(host, number, "parent-done");
      await host.issues.comment(number, doneComment(relationship.stories));
      settled.push(`#${number} closed`);
    } else if (await moveParent(host, number, "parent-dropped")) {
      // The Blocked stage is the mark: a Blocked Parent is skipped, so a retry posts no second comment.
      // A crash between the move and the comment leaves a Blocked Parent with no comment.
      await host.issues.comment(number, droppedComment(relationship.stories));
      settled.push(`#${number} blocked`);
    }
  }
  return settled.length === 0 ? "no Parent to settle" : settled.join(", ");
}

/** Applies `event` when it is legal at the Parent's stage. Returns whether it applied. */
async function moveParent(host: FactoryHost, number: number, event: IssueEvent): Promise<boolean> {
  if (plan((await host.issues.view(number)).labels, event) === undefined) return false;
  await applyEvent(host, number, event);
  return true;
}

function storyList(stories: readonly LinkedIssue[]): string {
  return stories.map((story) => `- #${story.number} ${story.title}: ${CLOSE_TEXT[story.closeReason ?? "other"]}`).join("\n");
}

function doneComment(stories: readonly LinkedIssue[]): string {
  return `Every Story of this Parent is closed, and at least one closed as completed, so the factory closed this Parent as completed.\n\n${storyList(stories)}`;
}

function droppedComment(stories: readonly LinkedIssue[]): string {
  return `Every Story of this Parent closed as not planned or as a duplicate, so the factory moved this Parent to Blocked and left it open.\n\n${storyList(stories)}\n\nTo decide the next step, close the Parent as not planned and open a new Candidate.`;
}
