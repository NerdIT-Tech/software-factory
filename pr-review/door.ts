// Decides whether a pull request is a one-way door: a change that is hard to
// reverse after release. Three things can make it one-way, and nothing makes
// it two-way again:
//
//   1. a deterministic door rule from the repository config,
//   2. a change to a human-review path,
//   3. the reviewer's own judgment,
//   4. an earlier review that made it one-way.
//
// A rule that throws counts as one-way, because an unknown is not safe.

import type { DoorRule, DoorRuleInput, PathTiers } from "../shared/config.ts";
import type { Door } from "../shared/lifecycle.ts";
import { pathsIn } from "../shared/protected.ts";

export interface ClassifiedDoor {
  readonly door: Door;
  readonly reasons: readonly string[];
}

/** Runs every door rule and returns the reasons the rules give for one-way. */
export async function ruleReasons(rules: readonly DoorRule[], input: DoorRuleInput): Promise<string[]> {
  const reasons: string[] = [];
  for (const [index, rule] of rules.entries()) {
    try {
      const verdict = await rule(input);
      if (verdict !== undefined) {
        reasons.push(verdict.reason);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      reasons.push(`door rule ${index + 1} failed (${message}), so the change counts as one-way until a person looks`);
    }
  }
  return reasons;
}

export interface DoorInput {
  /** The reasons that the repository's door rules gave. */
  readonly ruleReasons: readonly string[];
  readonly paths: readonly string[];
  readonly tiers: PathTiers;
  readonly reviewerDoor: Door;
  readonly reviewerReason: string;
  /** Whether an earlier review already labeled the pull request one-way. */
  readonly wasOneWay: boolean;
}

export function classifyDoor(input: DoorInput): ClassifiedDoor {
  const reasons = [...input.ruleReasons];
  const humanReview = pathsIn("human-review", input.paths, input.tiers);
  if (humanReview.length > 0) {
    reasons.push(`it touches paths that need human review: ${humanReview.join(", ")}`);
  }
  if (input.reviewerDoor === "one-way") {
    reasons.push(`the reviewer judged it one-way: ${input.reviewerReason}`);
  }
  if (input.wasOneWay) {
    reasons.push("an earlier review made it one-way, and a later review never lowers the door");
  }
  return { door: reasons.length > 0 ? "one-way" : "two-way", reasons };
}
