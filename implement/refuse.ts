// Preflight checks that run before the implementer starts. Each refusal has a
// stable reason code, so the issue comment can name it.

import type { RepoConfig } from "../shared/config.ts";
import type { LinkedIssue } from "../shared/host.ts";
import type { BrokenBlocker, RelationshipState } from "../shared/relationships.ts";
import { commitTypeFor } from "./pr-body.ts";

export type RefusalReason = "parent" | "broken-dependency" | "unreadable-blocker" | "no-spec" | "not-implementable" | "open-pr" | "foreign-commits";

export interface Refusal {
  readonly reason: RefusalReason;
  readonly detail: string;
}

export interface Preflight {
  /** The issue's relationship state. A Waiting issue never reaches the preflight checks, because the queue skips it. */
  readonly relationship: RelationshipState;
  readonly body: string;
  /** The issue's Issue type, or undefined when it has none. */
  readonly issueType: string | undefined;
  /** Whether a pull request is already open from the agent branch. */
  readonly hasOpenPr: boolean;
  /** The author emails of commits on the agent branch that the default branch lacks. */
  readonly branchAuthorEmails: readonly string[];
  /** The email the factory commits under. */
  readonly agentEmail: string;
}

/** Returns why the implementer must not start on this issue, or undefined when it may. */
export function refusalFor(input: Preflight, config: RepoConfig): Refusal | undefined {
  const relationship = relationshipRefusal(input.relationship);
  if (relationship !== undefined) {
    return relationship;
  }
  if (!/^##\s+Acceptance criteria\s*$/im.test(input.body)) {
    return { reason: "no-spec", detail: "The issue has no `## Acceptance criteria` section, so it isn't a spec." };
  }
  if (commitTypeFor(input.issueType, config) === undefined) {
    return {
      reason: "not-implementable",
      detail: `The issue needs one of these Issue types: ${config.commitTypes.map(([name]) => name).join(", ")}.`,
    };
  }
  if (input.hasOpenPr) {
    return { reason: "open-pr", detail: "A pull request is already open from the agent branch." };
  }
  const foreign = input.branchAuthorEmails.filter((email) => email !== input.agentEmail);
  if (foreign.length > 0) {
    return {
      reason: "foreign-commits",
      detail: "The agent branch holds commits from someone else, and the factory won't overwrite them.",
    };
  }
  return undefined;
}

/** Returns why the issue's relationships forbid a start, or undefined when they don't (R-FACTORY-005). */
function relationshipRefusal(state: RelationshipState): Refusal | undefined {
  if (state.kind === "parent") {
    const stories = state.stories.map((story) => `${name(story)} (${story.state})`).join(", ");
    return { reason: "parent", detail: `The issue is a Parent, and no one implements a Parent directly. Implement its Stories instead: ${stories}.` };
  }
  if (state.kind === "broken") {
    const unreadable = state.blockers.some((blocker) => blocker.state === "unreadable");
    const blockers = state.blockers.map(describeBroken).join("; ");
    const parent = state.parent === undefined ? "" : ` The issue is a Story of ${name(state.parent)}, and the Parent's Blockers count as its own.`;
    return {
      reason: unreadable ? "unreadable-blocker" : "broken-dependency",
      detail: `These Blockers will never clear: ${blockers}.${parent} A person must correct the links.`,
    };
  }
  return undefined;
}

function name(issue: LinkedIssue): string {
  return `${issue.repository}#${issue.number}`;
}

function describeBroken(blocker: BrokenBlocker): string {
  if (blocker.state === "unreadable") {
    return "a Blocker that the factory can't read (unreadable)";
  }
  const how = blocker.closeReason === "not_planned" ? "closed as not planned" : blocker.closeReason === "duplicate" ? "closed as a duplicate" : "closed";
  return `${name(blocker)} ${how}`;
}
