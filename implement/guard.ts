// The second layer of path protection. After a run, the publish job lists the
// paths that the run changed and asks this module whether the run may become a
// pull request. A deny rule can fail, and this check can't, because it reads
// the real diff.

import type { PathTiers } from "../shared/config.ts";
import { pathsIn, touchesHumanReview } from "../shared/protected.ts";

export type GuardResult =
  | { readonly kind: "refuse"; readonly reason: string }
  | { readonly kind: "allow"; readonly humanReview: boolean };

/** Decides whether a run that changed `changedPaths` may be pushed. */
export function guardChanges(changedPaths: readonly string[], tiers: PathTiers): GuardResult {
  const protectedPaths = pathsIn("never-edit", changedPaths, tiers);
  if (protectedPaths.length > 0) {
    return { kind: "refuse", reason: `the run changed never-edit paths, which agents never change: ${protectedPaths.join(", ")}` };
  }
  return { kind: "allow", humanReview: touchesHumanReview(changedPaths, tiers) };
}
