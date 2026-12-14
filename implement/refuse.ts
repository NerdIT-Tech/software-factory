// Preflight checks that run before the implementer starts. Each refusal has a
// stable reason code, so the issue comment can name it.

import type { RepoConfig } from "../shared/config.ts";
import { commitTypeFor } from "./pr-body.ts";

export type RefusalReason = "no-spec" | "not-implementable" | "open-pr" | "foreign-commits";

export interface Refusal {
  readonly reason: RefusalReason;
  readonly detail: string;
}

export interface Preflight {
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
