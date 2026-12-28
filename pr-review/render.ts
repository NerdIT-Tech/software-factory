// Turns a review into the text that GitHub shows: one review body, plus inline
// comments on the lines that the diff shows. A finding on any other line goes
// into the body, so no finding is lost.

import type { InlineComment } from "../shared/host.ts";
import { writeMarker } from "../shared/marker-comment.ts";
import type { ClassifiedDoor } from "./door.ts";
import { reviewMessage } from "./messages.ts";
import type { Review, SpecFinding, StandardsFinding } from "./review-output.ts";

/** A hidden marker that identifies the factory's reviews. */
export const REVIEW_MARKER = "<!-- factory-review -->";

const RUN_PREFIX = "<!-- factory-review-run:v1 ";

/**
 * A hidden marker that names the review run that posted a review. A rerun of the publish job
 * finds it to skip the review. Only a review that the factory's login wrote counts (R-FACTORY-008).
 */
export function reviewRunMarker(runId: string): string {
  return writeMarker(RUN_PREFIX, { runId });
}

export interface RenderedReview {
  readonly body: string;
  readonly comments: readonly InlineComment[];
}

function standardsText(finding: StandardsFinding): string {
  return reviewMessage("finding.standards", { severity: finding.severity, rule: finding.rule, body: finding.body });
}

function specText(finding: SpecFinding): string {
  return reviewMessage("finding.spec", { kind: finding.kind, body: finding.body });
}

function isVisible(visible: ReadonlyMap<string, ReadonlySet<number>>, file: string | undefined, line: number | undefined): boolean {
  return file !== undefined && line !== undefined && (visible.get(file)?.has(line) ?? false);
}

export function renderReview(review: Review, door: ClassifiedDoor, visible: ReadonlyMap<string, ReadonlySet<number>>, runId: string, relationshipNote: readonly string[] = []): RenderedReview {
  const comments: InlineComment[] = [];
  const outside: string[] = [];

  for (const finding of review.standards) {
    if (isVisible(visible, finding.file, finding.line)) {
      comments.push({ path: finding.file, line: finding.line, side: "RIGHT", body: standardsText(finding) });
    } else {
      outside.push(`- \`${finding.file}:${finding.line}\` ${standardsText(finding)}`);
    }
  }
  const specLines: string[] = [];
  for (const finding of review.spec) {
    if (finding.file !== undefined && finding.line !== undefined && isVisible(visible, finding.file, finding.line)) {
      comments.push({ path: finding.file, line: finding.line, side: "RIGHT", body: specText(finding) });
    } else {
      specLines.push(`- ${specText(finding)}`);
    }
  }

  const doorLine =
    door.door === "one-way"
      ? `${reviewMessage("door.oneWay")}\n${door.reasons.map((reason) => `- ${reason}`).join("\n")}`
      : reviewMessage("door.twoWay");

  const supersededNote =
    door.door === "one-way" && review.door.kind === "two-way"
      ? reviewMessage("door.superseded")
      : undefined;

  const sections = [REVIEW_MARKER, reviewRunMarker(runId), doorLine, ...(supersededNote === undefined ? [] : [supersededNote]), ...relationshipNote, review.summary];
  sections.push(reviewMessage(review.standards.length === 0 ? "standards.none" : review.standards.length === 1 ? "standards.one" : "standards.many", review.standards.length === 0 ? {} : { count: review.standards.length }));
  if (outside.length > 0) {
    sections.push(`${reviewMessage("standards.outside")}\n\n${outside.join("\n")}`);
  }
  const source = { source: review.specSource };
  sections.push(
    review.specSource === "none"
      ? reviewMessage("spec.unavailable", source)
      : specLines.length === 0 && review.spec.length === 0
        ? reviewMessage("spec.none", source)
        : specLines.length === 0
          ? reviewMessage(review.spec.length === 1 ? "spec.inline.one" : "spec.inline.many", { ...source, count: review.spec.length })
          : `${reviewMessage("spec.listed", source)}\n\n${specLines.join("\n")}`,
  );
  return { body: sections.join("\n\n"), comments };
}
