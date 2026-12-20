// The shadow Rung's record (R-FACTORY-008): the factory's own verdict on a pull
// request, kept as hidden marker comments, and the read that returns them.
//
// A marker is one pull request comment that holds only an HTML comment, so it
// renders no text. Its payload names the Slice, the head SHA, the verdict, a
// time, and the review's URL. It never holds review or finding text.

import { createHash } from "node:crypto";
import { z } from "zod";
import { actionableFindings } from "../address-review/actionable.ts";
import type { Review } from "../pr-review/review-output.ts";
import type { PathTiers } from "./config.ts";
import type { FactoryHost, PrTimes } from "./host.ts";
import type { Door } from "./lifecycle.ts";
import { pathsIn } from "./protected.ts";
import type { Slice } from "./trust.ts";

/**
 * The login that posts the markers: the default token of a workflow run, which
 * GitHub names `github-actions[bot]`. The writer and the reader both take it from here.
 */
export const FACTORY_LOGIN = "github-actions[bot]";

/** The tier name of a pull request that touches no tier path. */
export const OPEN_TIER = "open";

const PREFIX = "<!-- factory-shadow:v1 ";
const SUFFIX = " -->";

const PayloadSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("merge-approval"), verdict: z.enum(["approve", "withhold"]), key: z.undefined() }),
  z.object({ decision: z.literal("door-classification"), verdict: z.enum(["one-way", "two-way"]), key: z.undefined() }),
  z.object({ decision: z.literal("auto-fix"), verdict: z.enum(["fix", "leave"]), key: z.string().regex(/^[0-9a-f]{16}$/) }),
]);

const MarkerSchema = z
  .object({
    slice: z.object({ decision: z.string(), door: z.enum(["one-way", "two-way"]), tier: z.string().min(1) }),
    headSha: z.string().min(1),
    verdict: z.string(),
    at: z.string().min(1),
    reviewUrl: z.string().min(1),
    key: z.string().optional(),
  })
  .strict()
  .superRefine((marker, context) => {
    if (!PayloadSchema.safeParse({ decision: marker.slice.decision, verdict: marker.verdict, key: marker.key }).success) {
      context.addIssue({ code: "custom", message: "the decision, verdict, and key don't fit together" });
    }
  });

/** What one marker holds. */
export interface ShadowPayload {
  readonly slice: Slice;
  readonly headSha: string;
  /** `approve` or `withhold`; `one-way` or `two-way`; `fix` or `leave`, by the Slice's decision. */
  readonly verdict: string;
  /** An ISO 8601 time. */
  readonly at: string;
  readonly reviewUrl: string;
  /** For a fix verdict: a hash of the finding's location and body, which leaks no finding text. */
  readonly key?: string;
}

/** Returns the name of the strictest tier that a changed path matches, in the order `neverEdit`, `humanReview`, then `open`. */
export function tierName(paths: readonly string[], tiers: PathTiers): string {
  if (pathsIn("never-edit", paths, tiers).length > 0) return "neverEdit";
  if (pathsIn("human-review", paths, tiers).length > 0) return "humanReview";
  return OPEN_TIER;
}

function findingKey(location: string, body: string): string {
  return createHash("sha256").update(`${location}\n${body}`).digest("hex").slice(0, 16);
}

export interface ShadowInput {
  readonly review: Review;
  /** The final Door, from `classifyDoor`. */
  readonly door: Door;
  readonly paths: readonly string[];
  readonly tiers: PathTiers;
  readonly headSha: string;
  readonly reviewUrl: string;
  readonly at: string;
}

/** Returns the verdicts to record: merge approval, Door classification, and one fix verdict for each finding. */
export function shadowEntries(input: ShadowInput): ShadowPayload[] {
  const { review } = input;
  const tier = tierName(input.paths, input.tiers);
  const common = { headSha: input.headSha, at: input.at, reviewUrl: input.reviewUrl };
  const blocking = review.standards.some((finding) => finding.severity === "must") || review.spec.some((finding) => finding.kind === "missing" || finding.kind === "wrong");
  const entries: ShadowPayload[] = [
    { slice: { decision: "merge-approval", door: input.door, tier }, verdict: blocking ? "withhold" : "approve", ...common },
    { slice: { decision: "door-classification", door: review.door.kind, tier }, verdict: review.door.kind, ...common },
  ];
  const findings = [
    ...review.standards.map((finding) => ({ key: findingKey(`${finding.file}:${finding.line}`, finding.body), alone: { ...review, standards: [finding], spec: [] } })),
    ...review.spec.map((finding) => ({
      key: findingKey(finding.file !== undefined && finding.line !== undefined ? `${finding.file}:${finding.line}` : "the whole change", finding.body),
      alone: { ...review, standards: [], spec: [finding] },
    })),
  ];
  const seen = new Set<string>();
  for (const { key, alone } of findings) {
    if (seen.has(key)) continue;
    seen.add(key);
    const fix = input.door === "two-way" && actionableFindings(alone).length > 0;
    entries.push({ slice: { decision: "auto-fix", door: input.door, tier }, verdict: fix ? "fix" : "leave", key, ...common });
  }
  return entries;
}

/** Returns the comment body for a marker: an HTML comment that renders no text. */
function encode(payload: ShadowPayload): string {
  // Escaping ">" keeps "-->" out of the payload, so nothing can close the comment early.
  return `${PREFIX}${JSON.stringify(payload).replaceAll(">", "\\u003e")}${SUFFIX}`;
}

/** Returns the payload of a marker comment, or undefined when the body isn't a marker or its payload fails validation. */
function decode(body: string): ShadowPayload | undefined {
  const text = body.trim();
  if (!text.startsWith(PREFIX) || !text.endsWith(SUFFIX)) return undefined;
  try {
    const parsed = MarkerSchema.safeParse(JSON.parse(text.slice(PREFIX.length, text.length - SUFFIX.length)));
    return parsed.success ? (parsed.data as ShadowPayload) : undefined;
  } catch {
    return undefined;
  }
}

function identity(payload: ShadowPayload): string {
  return `${payload.slice.decision}/${payload.key ?? ""}/${payload.headSha}`;
}

/** Writes a marker comment for each entry that the pull request lacks. A repeat run for the same head SHA writes nothing new. */
export async function recordShadow(host: FactoryHost, prNumber: number, entries: readonly ShadowPayload[]): Promise<void> {
  // Only an unedited marker that the factory's login wrote counts, so a forged or edited marker can't suppress a record (R-FACTORY-008).
  const existing = new Set(
    (await host.prs.comments(prNumber)).filter((comment) => comment.author === FACTORY_LOGIN && !comment.edited).flatMap((comment) => decode(comment.body) ?? []).map(identity),
  );
  for (const entry of entries) {
    if (existing.has(identity(entry))) continue;
    await host.prs.comment(prNumber, encode(entry));
  }
}

/** One marker comment whose payload is valid. */
export interface ShadowMarker {
  readonly commentId: string;
  readonly author: string;
  readonly createdAt: string;
  /** Whether anyone edited the comment. */
  readonly edited: boolean;
  readonly payload: ShadowPayload;
}

export type ShadowRead =
  | {
      readonly status: "read";
      /** Every comment with a valid payload, whoever wrote it, with its edit state. */
      readonly markers: readonly ShadowMarker[];
      /** The markers that count: the factory's identity wrote them, nobody edited them, and they judge the latest head SHA. */
      readonly verdicts: readonly ShadowMarker[];
      /** The markers that judge an earlier head SHA than the latest one that the factory wrote. */
      readonly superseded: readonly ShadowMarker[];
      readonly times: PrTimes;
    }
  | { readonly status: "failed"; readonly reason: string };

/** Reads the shadow record of a pull request. A host read that throws gives a failed read, never an empty record. */
export async function readShadow(host: FactoryHost, prNumber: number): Promise<ShadowRead> {
  try {
    const comments = await host.prs.comments(prNumber);
    const times = await host.prs.times(prNumber);
    const markers = comments.flatMap((comment): ShadowMarker[] => {
      const payload = decode(comment.body);
      return payload === undefined ? [] : [{ commentId: comment.id, author: comment.author, createdAt: comment.createdAt, edited: comment.edited, payload }];
    });
    // The latest head SHA is the one in the newest marker that the factory wrote, so another identity can't supersede a verdict.
    const latest = markers.filter((marker) => marker.author === FACTORY_LOGIN).at(-1)?.payload.headSha;
    const taken = new Set<string>();
    const verdicts = markers.filter((marker) => {
      if (marker.author !== FACTORY_LOGIN || marker.edited || marker.payload.headSha !== latest || taken.has(identity(marker.payload))) return false;
      taken.add(identity(marker.payload));
      return true;
    });
    const superseded = markers.filter((marker) => latest !== undefined && marker.payload.headSha !== latest);
    return { status: "read", markers, verdicts, superseded, times };
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
}
