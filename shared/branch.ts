// The branch name that marks a branch as the agent's work on one issue. This
// module owns both directions of the rule: format a name from an issue number,
// and parse an issue number from a name.

const BRANCH_PREFIX = "agent/issue-";

/** Returns the branch that the agent uses for an issue. Throws unless `issueNumber` is a positive integer. */
export function branchFor(issueNumber: number): string {
  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    throw new Error(`an issue number must be a positive integer, not ${issueNumber}`);
  }
  return `${BRANCH_PREFIX}${issueNumber}`;
}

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
