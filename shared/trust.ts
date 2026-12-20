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

/** The highest Rung that the base allows for a Slice. Only a two-way Slice can leave Rung 1, so an unknown Door fails closed. */
export function ceilingOf(slice: Slice): Rung {
  return slice.door === "two-way" ? 4 : 1;
}

/** Names a Slice for an error message. */
export function sliceName(slice: Slice): string {
  return `${slice.decision}/${slice.door}/${slice.tier}`;
}

const DECISIONS: readonly string[] = ["merge-approval", "auto-fix", "door-classification"] satisfies readonly DecisionType[];
const DOORS: readonly string[] = ["one-way", "two-way"] satisfies readonly SliceDoor[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Returns the messages for one malformed entry, or an empty list when it is well formed. */
function shapeProblems(entry: unknown, index: number): string[] {
  const where = `trust[${index}]`;
  if (!isRecord(entry)) return [`${where} is not an object`];
  const problems: string[] = [];
  if (typeof entry.decision !== "string" || !DECISIONS.includes(entry.decision)) {
    problems.push(`${where} has a \`decision\` outside ${DECISIONS.join(", ")}`);
  }
  if (typeof entry.door !== "string" || !DOORS.includes(entry.door)) {
    problems.push(`${where} has a \`door\` outside ${DOORS.join(", ")}`);
  }
  if (typeof entry.tier !== "string" || entry.tier === "") problems.push(`${where} has no \`tier\``);
  if (!Number.isInteger(entry.rung) || (entry.rung as number) < 1 || (entry.rung as number) > 4) {
    problems.push(`${where} has a \`rung\` that is not an integer from 1 to 4`);
  }
  if (!isRecord(entry.thresholds)) {
    problems.push(`${where} has no \`thresholds\` object`);
  } else {
    for (const field of Object.keys(THRESHOLD_FLOORS)) {
      if (typeof entry.thresholds[field] !== "number" || Number.isNaN(entry.thresholds[field])) {
        problems.push(`${where} has a \`${field}\` that is not a number`);
      }
    }
  }
  return problems;
}

/**
 * Returns one message for each limit that the entries break or each malformed
 * entry, or an empty list. Takes `unknown` because a config is imported at run time.
 * `tierNames` are the config's path tiers: an entry whose `tier` isn't one of them is a problem.
 */
export function trustProblems(trust: unknown, tierNames: readonly string[]): string[] {
  if (!Array.isArray(trust)) return ["`trust` is not an array"];
  const problems: string[] = [];
  const seen = new Set<string>();
  trust.forEach((candidate: unknown, index) => {
    const malformed = shapeProblems(candidate, index);
    if (malformed.length > 0) {
      problems.push(...malformed);
      return;
    }
    const entry = candidate as TrustEntry;
    if (seen.has(sliceName(entry))) problems.push(`the Slice ${sliceName(entry)} has more than one entry`);
    seen.add(sliceName(entry));
    if (!tierNames.includes(entry.tier)) {
      problems.push(`the Slice ${sliceName(entry)} names a \`tier\` that isn't in \`tiers\` (${tierNames.join(", ")})`);
    }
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
  });
  return problems;
}

/**
 * Returns the Rung of a Slice: 1 when the config has no entry for it, and never above the Slice's ceiling.
 * No job reads this yet. R-FACTORY-008 says a Slice leaves Rung 1 only after the Candidate that records its Evidence has a passing read test, so the job that first acts on a Rung above 1 must enforce that gate.
 */
export function rungOf(config: Pick<RepoConfig, "trust">, slice: Slice): Rung {
  const entry = config.trust?.find((candidate) => sliceName(candidate) === sliceName(slice));
  return entry === undefined ? 1 : (Math.min(entry.rung, ceilingOf(slice)) as Rung);
}
