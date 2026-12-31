// Which paths an agent may change, and which need a person.
//
// The tiers, from strictest to loosest. The first match wins.
//   never-edit    The agent never changes these. A push that touches one is refused.
//   human-review  The agent may change these, but a person reviews the pull
//                 request, and its door is one-way.
//   open          Everything else.
//
// The lists come from the repository config. The base only knows that changes
// to workflow files are never allowed, because the push token can't make them.

import type { PathTiers } from "./config.ts";
import { matchesAny } from "./glob.ts";

export type Tier = "never-edit" | "human-review" | "open";

/** Workflow files are never edited by an agent, whatever the repository config says. */
const WORKFLOWS_GLOB = ".github/workflows/**";

/** Returns every never-edit entry: the workflow files, then the repository config's list. */
export function neverEditEntries(tiers: PathTiers): string[] {
  return [WORKFLOWS_GLOB, ...tiers.neverEdit];
}

/** Returns the tier of a repository-relative path that uses forward slashes. */
export function tierOf(path: string, tiers: PathTiers): Tier {
  if (matchesAny(path, neverEditEntries(tiers))) {
    return "never-edit";
  }
  if (matchesAny(path, tiers.humanReview)) {
    return "human-review";
  }
  return "open";
}

/** Returns the paths in `paths` that belong to `tier`. */
export function pathsIn(tier: Tier, paths: readonly string[], tiers: PathTiers): string[] {
  return paths.filter((path) => tierOf(path, tiers) === tier);
}

export function touchesHumanReview(paths: readonly string[], tiers: PathTiers): boolean {
  return pathsIn("human-review", paths, tiers).length > 0;
}
