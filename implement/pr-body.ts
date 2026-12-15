// Builds the pull request title and body for an implemented issue. The title
// is a Conventional Commit header, `type(scope): subject`, and the body links
// the issue.

import type { RepoConfig } from "../shared/config.ts";
import { ruleFor } from "../shared/issue.ts";

const MAX_TITLE_LENGTH = 100;

/** Returns the Conventional Commit type for an Issue type, or undefined when none maps and there is no default. */
export function commitTypeFor(issueType: string | undefined, config: RepoConfig): string | undefined {
  return ruleFor(config.commitTypes, issueType) ?? config.defaultCommitType;
}

/** Removes leading `[Tag]` markers and lowercases an ordinary first word. */
export function subjectFrom(issueTitle: string): string {
  const stripped = issueTitle.replace(/^(\s*\[[^\]]*\])+\s*/, "").trim();
  if (stripped.length > 1 && /^[A-Z][a-z]/.test(stripped)) {
    return stripped.charAt(0).toLowerCase() + stripped.slice(1);
  }
  return stripped;
}

/** Returns the pull request title. */
export function prTitle(type: string, scope: string, issueTitle: string): string {
  const title = `${type}(${scope}): ${subjectFrom(issueTitle)}`;
  return title.length <= MAX_TITLE_LENGTH ? title : `${title.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`;
}

/** Returns the pull request body: the issue link, the preface, the agent's notes, and the attribution line. */
export function prBody(issueNumber: number, notes: string, preface = ""): string {
  const trimmed = notes.trim();
  const sections = [`Closes #${issueNumber}.`];
  const lead = preface.trim();
  if (lead !== "") {
    sections.push(lead);
  }
  if (trimmed !== "") {
    // Notes that open with their own heading need no wrapper, which would leave an empty `## Notes` section.
    sections.push(/^#{1,6} /.test(trimmed) ? trimmed : `## Notes\n\n${trimmed}`);
  }
  sections.push("🤖 Generated with [Claude Code](https://claude.com/claude-code)");
  return sections.join("\n\n");
}
