// The text of the specifier prompt's "Related issues" section: this issue's
// links and the other open issues. The fetch job reads it, so the specifier
// sees links and open issues only through its prompt, never through a tool or
// a search (R-FACTORY-005). Titles only: no body reaches the prompt.

import type { FactoryHost, LinkedIssue, OpenIssueSummary } from "../shared/host.ts";
import type { Issue } from "../shared/issue.ts";
import { stageOf } from "../shared/lifecycle.ts";
import { blockerState } from "../shared/relationships.ts";

/** How many other open issues the section lists at most. */
export const OPEN_ISSUE_LIMIT = 100;

const STATE_TEXT = { open: "open", cleared: "cleared", broken: "Broken dependency" } as const;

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
    const prefix = linked.repository.toLowerCase() === host.repository.toLowerCase() ? "" : linked.repository;
    return `${prefix}#${linked.number} ${JSON.stringify(linked.title)}`;
  };
  const links = [
    ...blockers.map((blocker) =>
      blocker.state === "unreadable"
        ? `- Blocked by an issue the factory can't read: ${STATE_TEXT.broken}`
        : `- Blocked by ${ref(blocker)}: ${STATE_TEXT[blockerState(blocker)]}`,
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
    listed.length === 0 ? "None." : listed.map(summaryLine).join("\n"),
    ...(cut ? ["", `The repository has more open issues. This list shows only the ${OPEN_ISSUE_LIMIT} most recently updated.`] : []),
  ].join("\n");
}

function summaryLine(other: OpenIssueSummary): string {
  return `- #${other.number} ${JSON.stringify(other.title)} (Issue type: ${other.issueType ?? "none"}; stage: ${stageOf(other.labels)})`;
}
