// The Trust ladder in the Repository config (R-FACTORY-008): the types for a
// trust entry, the base's limits on one, and the function that reads a Rung.

import type { RepoConfig } from "./config.ts";

/** The decision types that a Slice covers. */
export type DecisionType = "merge-approval" | "auto-fix" | "door-classification";

export type SliceDoor = "one-way" | "two-way";

/** One Rung of the Trust ladder: 1 a person decides, 2 shadow, 3 the factory decides and a person audits, 4 no audit. */
export type Rung = 1 | 2 | 3 | 4;

/** The unit that earns trust: one decision type, one Door, and one path tier. */
export interface Slice {
  readonly decision: DecisionType;
  readonly door: SliceDoor;
  /** The name of a path tier, such as `humanReview`. */
  readonly tier: string;
}

/** The promotion thresholds for one Slice. */
export interface TrustThresholds {
  /** Consecutive matches that make a Slice eligible to go from Rung 2 to Rung 3. */
  readonly matchesToRung3: number;
  /** Consecutive matches that make a Slice eligible to go from Rung 3 to Rung 4. */
  readonly matchesToRung4: number;
  /** The days within which the matches must fall. */
  readonly maxAgeDays: number;
  /** The days that the post-merge window stays open for each counted pull request. */
  readonly postMergeWindowDays: number;
}

/** One trust entry: a Slice, the Rung that the config holds it at, and its thresholds. */
export interface TrustEntry extends Slice {
  readonly rung: Rung;
  readonly thresholds: TrustThresholds;
}

/** The lowest value that the base allows for each threshold. A config can raise one, never lower it. */
export const THRESHOLD_FLOORS: TrustThresholds = {
  matchesToRung3: 20,
  matchesToRung4: 50,
  maxAgeDays: 90,
  postMergeWindowDays: 14,
};

/** The highest Rung that the base allows for a Slice. A one-way Slice never leaves Rung 1. */
export function ceilingOf(slice: Slice): Rung {
  return slice.door === "one-way" ? 1 : 4;
}

/** Names a Slice for an error message. */
export function sliceName(slice: Slice): string {
  return `${slice.decision}/${slice.door}/${slice.tier}`;
}

/** Returns one message for each limit that the entries break, or an empty list. */
export function trustProblems(trust: readonly TrustEntry[]): string[] {
  const problems: string[] = [];
  for (const entry of trust) {
    const ceiling = ceilingOf(entry);
    if (entry.rung > ceiling) {
      problems.push(
        `the Slice ${sliceName(entry)} is at Rung ${entry.rung}, above its ceiling of Rung ${ceiling}${entry.door === "one-way" ? " (a one-way Slice stays at Rung 1)" : ""}`,
      );
    }
    for (const field of Object.keys(THRESHOLD_FLOORS) as (keyof TrustThresholds)[]) {
      if (entry.thresholds[field] < THRESHOLD_FLOORS[field]) {
        problems.push(`the Slice ${sliceName(entry)} sets \`${field}\` to ${entry.thresholds[field]}, below its floor of ${THRESHOLD_FLOORS[field]}`);
      }
    }
  }
  return problems;
}

/** Returns the Rung of a Slice: 1 when the config has no entry for it, and never above the Slice's ceiling. */
export function rungOf(config: Pick<RepoConfig, "trust">, slice: Slice): Rung {
  const entry = config.trust?.find((candidate) => sliceName(candidate) === sliceName(slice));
  return entry === undefined ? 1 : (Math.min(entry.rung, ceilingOf(slice)) as Rung);
}
