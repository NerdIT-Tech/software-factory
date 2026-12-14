// The text of the specifier's related issues: this issue's links and the other
// open issues. The fetch job reads it, and the specifier reads it only as an
// input file that the factory writes for the run, never through a tool or a
// search (R-FACTORY-005, R-FACTORY-006). Titles only: no body reaches it.

import type { FactoryHost, LinkedIssue, OpenIssueSummary } from "../shared/host.ts";
import type { Issue } from "../shared/issue.ts";
import { stageOf } from "../shared/lifecycle.ts";
import { BLOCKER_STATE_TEXT, blockerState, isInRepository } from "../shared/relationships.ts";

/** How many other open issues the section lists at most. */
export const OPEN_ISSUE_LIMIT = 100;

/** Reads the issue's links and the other open issues, and formats them. Throws when any read fails, so the run fails before it changes a label. */
export async function readRelatedIssues(host: FactoryHost, issue: Issue): Promise<string> {
  const [blockers, blocking, parent, subIssues, recent] = await Promise.all([
    host.issues.blockedBy(issue.number),
    host.issues.blocking(issue.number),
    host.issues.parent(issue.number),
    host.issues.subIssues(issue.number),
    // One more than the limit, plus one for this issue, tells whether the list is cut.
    host.issues.listRecentlyUpdated(OPEN_ISSUE_LIMIT + 2),
  ]);

  const ref = (linked: LinkedIssue): string => {
    const prefix = isInRepository(host, linked) ? "" : linked.repository;
    return `${prefix}#${linked.number} ${JSON.stringify(linked.title)}`;
  };
  const links = [
    ...blockers.map((blocker) =>
      blocker.state === "unreadable"
        ? `- Blocker the factory can't read: ${BLOCKER_STATE_TEXT.broken}`
        : `- Blocker: ${ref(blocker)}: ${BLOCKER_STATE_TEXT[blockerState(blocker)]}`,
    ),
    ...blocking.map((dependent) => `- Blocks ${ref(dependent)}`),
    ...(parent === undefined ? [] : [`- Parent: ${ref(parent)}`]),
    ...subIssues.map((sub) => `- Sub-issue: ${ref(sub)}`),
  ];

  const others = recent.filter((other) => other.number !== issue.number);
  const listed = others.slice(0, OPEN_ISSUE_LIMIT);
  const cut = others.length > listed.length;

  return [
    "### This issue's links",
    "",
    links.length === 0 ? "None." : links.join("\n"),
    "",
    "### Other open issues",
    "",
    listed.length === 0 ? "None." : listed.map(openIssueLine).join("\n"),
    ...(cut ? ["", `The repository has more open issues. This list shows only the ${OPEN_ISSUE_LIMIT} most recently updated.`] : []),
  ].join("\n");
}

/** Returns one line of "Other open issues": the number, the title as data, the Issue type, and the stage. */
function openIssueLine(other: OpenIssueSummary): string {
  return `- #${other.number} ${JSON.stringify(other.title)} (Issue type: ${other.issueType ?? "none"}; stage: ${stageOf(other.labels)})`;
}
