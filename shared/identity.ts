// The identities that the factory acts under.

import type { PrComment } from "./host.ts";

// The git identity of the factory's agent. The agent job configures git with
// it, and the preflight check treats any other author on an agent branch as a
// person whose commits the factory must not overwrite.
export const AGENT_NAME = "software-factory";
export const AGENT_EMAIL = "software-factory@users.noreply.github.com";

/**
 * The login that posts the factory's comments and reviews: the default token of a
 * workflow run, which GitHub names `github-actions[bot]`.
 */
export const FACTORY_LOGIN = "github-actions[bot]";

/** Reports whether the factory's login wrote `comment` and nobody edited it. Only such a comment counts as the factory's own record (R-FACTORY-008). */
export function isUneditedFactoryComment(comment: Pick<PrComment, "author" | "edited">): boolean {
  return comment.author === FACTORY_LOGIN && !comment.edited;
}
