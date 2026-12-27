// The CI results the reviewer reads before it judges the spec axis. The review
// waits for the configured workflows to finish. A check that fails, is
// cancelled, or doesn't finish in time counts as an unmet acceptance criterion.

import type { CheckResult, FactoryHost } from "../shared/host.ts";
import { reviewMessage } from "./messages.ts";
import type { Review, SpecFinding } from "./review-output.ts";

export interface ChecksSummary {
  /** The checks from the configured workflows, as they stood when the wait ended. */
  readonly results: readonly CheckResult[];
  /** Whether the wait ended before every check finished. */
  readonly timedOut: boolean;
}

const POLL_SECONDS = 30;

/** Waits until every check from `workflows` finishes, or `timeoutSeconds` pass. */
export async function waitForChecks(host: FactoryHost, number: number, workflows: readonly string[], timeoutSeconds: number): Promise<ChecksSummary> {
  if (workflows.length === 0) {
    return { results: [], timedOut: false };
  }
  let waited = 0;
  for (;;) {
    const results = (await host.prs.checks(number)).filter((check) => workflows.includes(check.workflow));
    const done = results.length > 0 && results.every((check) => check.bucket !== "pending");
    if (done || waited >= timeoutSeconds) {
      return { results, timedOut: !done };
    }
    const step = Math.min(POLL_SECONDS, timeoutSeconds - waited);
    await host.sleep(step);
    waited += step;
  }
}

/** Returns one spec finding for each unmet check. */
export function unmetChecks(summary: ChecksSummary, workflows: readonly string[]): SpecFinding[] {
  const findings: SpecFinding[] = summary.results
    .filter((check) => check.bucket === "fail" || check.bucket === "cancel" || check.bucket === "pending")
    .map((check) => ({
      kind: "missing",
      body: reviewMessage(check.bucket === "pending" ? "checks.unmet.pending" : check.bucket === "fail" ? "checks.unmet.failed" : "checks.unmet.cancelled", { name: check.name, link: check.link }),
    }));
  if (summary.timedOut && summary.results.length === 0) {
    findings.push({ kind: "missing", body: reviewMessage("checks.unreported", { workflows: workflows.map((name) => `\`${name}\``).join(", ") }) });
  }
  return findings;
}

/** Returns the review with the unmet checks added to its spec findings. */
export function withCheckFindings(review: Review, summary: ChecksSummary, workflows: readonly string[]): Review {
  return { ...review, spec: [...unmetChecks(summary, workflows), ...review.spec] };
}

/** Formats the check results for the reviewer's prompt. */
export function formatChecks(summary: ChecksSummary, workflows: readonly string[]): string {
  if (workflows.length === 0) {
    return "This repository configures no checks for the review to read.";
  }
  const lines = summary.results.map((check) => `- ${check.name} (${check.workflow}): ${check.bucket === "pending" ? "didn't finish" : check.bucket} ${check.link}`);
  if (summary.timedOut) {
    lines.push("- The wait for checks timed out before every check finished.");
  }
  return lines.length === 0 ? "No checks reported." : lines.join("\n");
}
