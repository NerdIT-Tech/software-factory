// What an agent may do inside its run. These rules are the first of two
// layers. The second layer checks the paths that a finished run changed (see
// implement/guard.ts), because a deny rule is only as strong as the agent
// runtime that enforces it.
//
// No agent can push, open a pull request, or call the GitHub CLI. Scripts in a
// separate job do that with a different credential.

import type { PathTiers } from "./config.ts";
import { WORKFLOWS_GLOB } from "./protected.ts";

export type Access = "read-only" | "edit";

export interface Permissions {
  readonly mode: "dontAsk" | "bypassPermissions";
  readonly allow: readonly string[];
  readonly deny: readonly string[];
}

const NEVER = ["Bash(git push:*)", "Bash(gh:*)", "Bash(curl:*)", "Bash(wget:*)"] as const;

const READ_ONLY_ALLOW = [
  "Read",
  "Grep",
  "Glob",
  "Bash(git log:*)",
  "Bash(git diff:*)",
  "Bash(git show:*)",
  "Bash(git ls-files:*)",
  "Bash(git rev-parse:*)",
  "Bash(ls:*)",
] as const;

/** Returns the Edit and Write deny rules for each never-edit entry. */
function neverEditRules(tiers: PathTiers): string[] {
  const entries = [WORKFLOWS_GLOB, ...tiers.neverEdit].map((entry) => (entry.endsWith("/") ? `${entry}**` : entry));
  return [...new Set(entries)].flatMap((entry) => [`Edit(${entry})`, `Write(${entry})`]);
}

/**
 * Returns the permissions for a run. A read-only run may read the repository
 * and nothing else: the runtime denies every tool that is not listed. An edit
 * run may use every tool except the denied ones.
 */
export function permissionsFor(access: Access, tiers: PathTiers): Permissions {
  const never = [...NEVER, ...neverEditRules(tiers)];
  if (access === "read-only") {
    return {
      mode: "dontAsk",
      allow: READ_ONLY_ALLOW,
      deny: [...never, "Edit", "Write", "NotebookEdit", "Bash(git commit:*)"],
    };
  }
  return { mode: "bypassPermissions", allow: [], deny: never };
}
