// The closeout flow's one job. factory-closeout.yml runs it, with no model,
// when an agent pull request closes. A merged pull request finishes its issue;
// a pull request closed without merging blocks its issue for a person.

import { BRANCH_PREFIX } from "../implement/branch.ts";
import type { FactoryHost } from "../shared/host.ts";
import { applyEvent } from "../shared/issue.ts";
import { stageOf } from "../shared/lifecycle.ts";

/** Returns the issue number that an agent branch works on, or undefined for any other branch. */
export function issueOfBranch(branch: string): number | undefined {
  if (!branch.startsWith(BRANCH_PREFIX)) {
    return undefined;
  }
  const suffix = branch.slice(BRANCH_PREFIX.length);
  // Accept decimal digits only. Number("1e2") is 100, and a branch name must not reach another issue.
  if (!/^[1-9]\d{0,8}$/.test(suffix)) {
    return undefined;
  }
  return Number(suffix);
}

/** Moves the pull request's issue off the pr-open stage. Returns what it did, for the log. */
export async function closeout(host: FactoryHost, input: { readonly prNumber: number; readonly branch: string; readonly merged: boolean }): Promise<string> {
  const issueNumber = issueOfBranch(input.branch);
  if (issueNumber === undefined) {
    return `pull request #${input.prNumber} isn't an agent pull request`;
  }
  // Agent pull requests for one issue share a branch name. Leave the labels alone unless this is the current one.
  const open = await host.prs.openForBranch(input.branch);
  if (open.some((number) => number !== input.prNumber)) {
    return `another pull request is open for issue #${issueNumber}`;
  }
  const issue = await host.issues.view(issueNumber);
  if (stageOf(issue.labels) !== "PrOpen") {
    return `issue #${issueNumber} is at stage ${stageOf(issue.labels)}`;
  }
  await applyEvent(host, issueNumber, input.merged ? "pr-merged" : "pr-closed");
  if (!input.merged) {
    await host.issues.comment(issueNumber, `Pull request #${input.prNumber} closed without merging, so a person decides what happens next.`);
  }
  return `issue #${issueNumber} closed out`;
}
