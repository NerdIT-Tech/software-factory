// The shadow comparison (R-FACTORY-008): when a pull request closes, a
// deterministic function compares the factory's shadow verdict for the final head
// SHA with the person's decision, and records the result in one comment per
// decision type. No model runs here and none can.

import { z } from "zod";
import type { RepoConfig } from "../shared/config.ts";
import { matchesAny } from "../shared/glob.ts";
import type { FactoryHost, LabelEvent, PrDecision, PrView } from "../shared/host.ts";
import { LABELS } from "../shared/labels.ts";
import { readMarker, writeMarker } from "../shared/marker-comment.ts";
import { FACTORY_LOGIN, readShadow, type ShadowMarker } from "../shared/trust-shadow.ts";
import type { Slice } from "../shared/trust.ts";

export type Outcome = "match" | "unsafe-miss" | "cautious-miss" | "no-verdict";

/** The three must-catch misses that reset a Slice's run. */
export type Flag = "human-review-merge" | "door-misclassified-two-way" | "failing-required-check-merge";

/**
 * The only sources of Evidence (R-FACTORY-008). Agreement between the reviewer and the implementer
 * isn't a source, so it has no way to appear as Evidence.
 */
export const EVIDENCE_SOURCES = ["post-merge-outcome", "independent-check", "mutation-or-property-test"] as const;

/** One piece of Evidence that a record holds. */
export interface Evidence {
  readonly source: (typeof EVIDENCE_SOURCES)[number];
  readonly name: string;
  /** An ISO 8601 time. */
  readonly at: string;
  readonly onBaseBranch: boolean;
  readonly agentControlled: boolean;
}

/** What one comparison comment holds: values and links, never review content. */
export interface ComparisonRecord {
  readonly slice: Slice;
  /** The pull request's final head SHA. */
  readonly headSha: string;
  readonly outcome: Outcome;
  readonly flags: readonly Flag[];
  /** An ISO 8601 time. */
  readonly at: string;
  /** The web address of the shadow marker that the comparison used. */
  readonly shadowUrl: string;
  /** The pull request that the record judges. */
  readonly prNumber: number;
  /** An ISO 8601 time, or `null` when the pull request closed without a merge. */
  readonly mergedAt: string | null;
  readonly evidence: readonly Evidence[];
}

const PREFIX = "<!-- factory-compare:v1 ";

/** The fields that an earlier run's record lacks. */
const ADDED_FIELDS = ["prNumber", "mergedAt", "evidence"] as const;
type AddedField = (typeof ADDED_FIELDS)[number];

const FullSchema = z.object({
  slice: z.object({ decision: z.string(), door: z.enum(["one-way", "two-way"]), tier: z.string().min(1) }),
  headSha: z.string().min(1),
  outcome: z.enum(["match", "unsafe-miss", "cautious-miss", "no-verdict"]),
  flags: z.array(z.enum(["human-review-merge", "door-misclassified-two-way", "failing-required-check-merge"])),
  at: z.string().min(1),
  shadowUrl: z.string(),
  prNumber: z.number().int().optional(),
  mergedAt: z.string().min(1).nullable().optional(),
  evidence: z
    .array(z.object({ source: z.enum(EVIDENCE_SOURCES), name: z.string(), at: z.string().min(1), onBaseBranch: z.boolean(), agentControlled: z.boolean() }))
    .optional(),
});

/** The part of a record that the dedupe check needs. */
const RecordSchema = FullSchema.pick({ slice: true, headSha: true });

/** A record that an earlier run wrote, which lacks one or more of the added fields. */
export type IncompleteRecord = Omit<ComparisonRecord, AddedField> & Partial<Pick<ComparisonRecord, AddedField>>;

/** One decoded record. An incomplete one names its missing fields, so a later check can fail closed on it. */
export type DecodedComparison =
  | { readonly complete: true; readonly record: ComparisonRecord }
  | { readonly complete: false; readonly missing: readonly AddedField[]; readonly record: IncompleteRecord };

/** Returns the head SHA and decision type of a record comment, or undefined when the body isn't one. */
function decode(body: string): { readonly headSha: string; readonly decision: string } | undefined {
  const parsed = RecordSchema.safeParse(readMarker(PREFIX, body));
  return parsed.success ? { headSha: parsed.data.headSha, decision: parsed.data.slice.decision } : undefined;
}

/** Returns the full record of a comment, or undefined when the body isn't one or its payload fails validation. */
function decodeFull(body: string): DecodedComparison | undefined {
  const parsed = FullSchema.safeParse(readMarker(PREFIX, body));
  if (!parsed.success) return undefined;
  const record = parsed.data as IncompleteRecord;
  const missing = ADDED_FIELDS.filter((field) => record[field] === undefined);
  return missing.length === 0 ? { complete: true, record: record as ComparisonRecord } : { complete: false, missing, record };
}

export type ComparisonRead =
  | {
      readonly status: "read";
      /** The records that the factory's login wrote and nobody edited. */
      readonly records: readonly DecodedComparison[];
    }
  | { readonly status: "failed"; readonly reason: string };

/** Reads the comparison records of a pull request. A host read that throws gives a failed read, never an empty list. */
export async function readComparisons(host: FactoryHost, prNumber: number): Promise<ComparisonRead> {
  try {
    const comments = await host.prs.comments(prNumber);
    const records = comments.filter((comment) => comment.author === FACTORY_LOGIN && !comment.edited).flatMap((comment) => decodeFull(comment.body) ?? []);
    return { status: "read", records };
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
}

/** A person's decision, in the factory's terms: "permissive" is "would merge" or two-way. */
interface Judgment {
  readonly permissive: boolean;
  readonly at: string;
}

// An approving review counts as "would merge" even if it was left on an earlier head SHA or dismissed
// later, because the host reports only reviews in the APPROVED state. This choice sets the evidence
// that R-FACTORY-008 counts, so change it only with that rule.
function mergeJudgment(pr: PrView, decision: PrDecision): Judgment | undefined {
  const closer = decision.closedBy;
  if (closer === undefined || !closer.actor.person) return undefined;
  if (pr.state === "CLOSED") return { permissive: false, at: closer.at };
  const approved = decision.approvals.some((approval) => approval.actor.person && Date.parse(approval.at) <= Date.parse(closer.at));
  return approved ? { permissive: true, at: closer.at } : undefined;
}

function doorJudgment(pr: PrView, events: readonly LabelEvent[]): Judgment | undefined {
  // A one-way label wins when both labels are on, because that is the safer reading.
  const label = pr.labels.includes(LABELS.doorOneWay) ? LABELS.doorOneWay : pr.labels.includes(LABELS.doorTwoWay) ? LABELS.doorTwoWay : undefined;
  const added = events.filter((event) => event.label === label && event.action === "added").at(-1);
  return added === undefined || !added.actor.person ? undefined : { permissive: label === LABELS.doorTwoWay, at: added.at };
}

function outcomeOf(marker: ShadowMarker | undefined, judgment: Judgment | undefined): Outcome {
  if (marker === undefined || judgment === undefined) return "no-verdict";
  // The person's decision counts only if they recorded it before the marker existed (R-FACTORY-008).
  if (!(Date.parse(judgment.at) < Date.parse(marker.createdAt))) return "no-verdict";
  const permissive = marker.payload.verdict === "approve" || marker.payload.verdict === "two-way";
  if (permissive === judgment.permissive) return "match";
  return permissive ? "unsafe-miss" : "cautious-miss";
}

/**
 * Compares the shadow verdicts of a closed pull request with the person's decisions and records each result.
 * Acts only on a closed pull request. Every read comes first, so a failed read throws before anything is written.
 * Returns a one-line log message.
 */
export async function compareShadow(host: FactoryHost, config: RepoConfig, prNumber: number): Promise<string> {
  const pr = await host.prs.view(prNumber);
  if (pr.state === "OPEN") return `pull request #${prNumber} is open, so nothing is compared`;
  const shadow = await readShadow(host, prNumber);
  if (shadow.status === "failed") throw new Error(`the shadow read failed: ${shadow.reason}`);
  const comments = await host.prs.comments(prNumber);
  const decision = await host.prs.decision(prNumber);
  const events = await host.prs.labelEvents(prNumber);
  const { mergedAt } = await host.prs.times(prNumber);
  const failing = (await host.prs.requiredChecks(prNumber)).some((check) => check.bucket === "fail");

  const merged = pr.state === "MERGED";
  // A merged pull request with no merge time leaves the field out, so the record decodes as incomplete and a later check fails closed (R-FACTORY-008).
  const mergedAtField = merged ? (mergedAt === undefined ? {} : { mergedAt }) : { mergedAt: null };
  const humanReview = pr.files.some((file) => matchesAny(file, config.tiers.humanReview));
  const recorded = new Set(comments.filter((comment) => comment.author === FACTORY_LOGIN && !comment.edited).flatMap((comment) => decode(comment.body) ?? []).map((record) => `${record.decision}/${record.headSha}`));

  const records: ComparisonRecord[] = [];
  for (const type of ["merge-approval", "door-classification"]) {
    if (recorded.has(`${type}/${pr.headSha}`)) continue;
    const counted = shadow.verdicts.find((marker) => marker.payload.slice.decision === type && marker.payload.headSha === pr.headSha);
    // Without a counted marker, the newest marker of any kind only names the Slice, and the outcome is no verdict.
    const marker = counted ?? shadow.markers.filter((candidate) => candidate.payload.slice.decision === type).at(-1);
    if (marker === undefined) continue;
    const judgment = type === "merge-approval" ? mergeJudgment(pr, decision) : doorJudgment(pr, events);
    const outcome = outcomeOf(counted, judgment);
    const flags: Flag[] = [];
    if (outcome !== "no-verdict" && type === "merge-approval" && merged && marker.payload.verdict === "approve") {
      if (humanReview) flags.push("human-review-merge");
      if (failing) flags.push("failing-required-check-merge");
    }
    if (outcome !== "no-verdict" && type === "door-classification" && marker.payload.verdict === "two-way" && judgment?.permissive === false) {
      flags.push("door-misclassified-two-way");
    }
    const url = comments.find((comment) => comment.id === marker.commentId)?.url ?? "";
    records.push({ slice: marker.payload.slice, headSha: pr.headSha, outcome, flags, at: new Date().toISOString(), shadowUrl: url, prNumber, ...mergedAtField, evidence: [] } as ComparisonRecord);
  }

  for (const record of records) await host.prs.comment(prNumber, writeMarker(PREFIX, record));
  return records.length === 0
    ? `pull request #${prNumber} has nothing new to compare`
    : `pull request #${prNumber}: ${records.map((record) => `${record.slice.decision} ${record.outcome}`).join(", ")}`;
}
