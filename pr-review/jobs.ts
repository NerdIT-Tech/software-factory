// The review flow's jobs. factory-pr-review.yml runs them in order:
//
//   prepare  default token, no model: decide whether to review, run the door
//            rules, wait for the CI checks, and collect what the reviewer reads
//   agent    agent credential, read-only: review the change
//   publish  default token, no model: classify the door, post the review, set
//            the labels, record the shadow verdicts, and dispatch the addresser
//            or hand off to a person

import { join } from "node:path";
import { z } from "zod";
import { actionableFindings } from "../address-review/actionable.ts";
import { countRounds } from "../address-review/rounds.ts";
import type { RepoConfig } from "../shared/config.ts";
import type { Blocker, FactoryHost } from "../shared/host.ts";
import { implementContext } from "../shared/issue.ts";
import { addressDecision } from "../shared/lifecycle.ts";
import { readMarker, writeMarker } from "../shared/marker-comment.ts";
import { isInRepository, relationshipState } from "../shared/relationships.ts";
import { loadPrompt, repoValues } from "../shared/prompt.ts";
import { agentRequest } from "../shared/runner.ts";
import { FACTORY_LOGIN, recordShadow, shadowEntries } from "../shared/trust-shadow.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";
import { formatChecks, waitForChecks, withCheckFindings, type ChecksSummary } from "./checks.ts";
import { classifyDoor, ruleReasons } from "./door.ts";
import { closesIssue, formatPr, isAgentBranch, shouldReview, specIssueNumber } from "./context.ts";
import { visibleLines } from "./diff.ts";
import { applyNeedsHuman, applyReviewDoor, isOneWayNow } from "./labels.ts";
import { reviewMessage } from "./messages.ts";
import { REVIEW_MARKER, renderReview, reviewRunMarker } from "./render.ts";
import { ReviewSchema, type Review } from "./review-output.ts";

export interface PrInfo {
  readonly number: number;
  readonly headSha: string;
  readonly branch: string;
  readonly agent: boolean;
  readonly paths: readonly string[];
  readonly labels: readonly string[];
  readonly situation: "first" | "followup";
  readonly addressRounds: number;
  readonly prContext: string;
  readonly specContext: string;
  readonly specSource: string;
  /** The reasons the repository's door rules gave for one-way. */
  readonly ruleReasons: readonly string[];
  /** The lines that say how the issue relates to other work, as of the prepare job. Empty when there is nothing to say (R-FACTORY-005). */
  readonly relationshipNote: readonly string[];
  readonly checks: ChecksSummary;
}

export type PrepareResult = { readonly go: false; readonly reason: string } | { readonly go: true; readonly info: PrInfo; readonly diff: string };

/** What the review run hands to the address flow. */
export interface ReviewArtifact {
  readonly info: PrInfo;
  readonly review: Review;
}

/** Writes a Blocker as the review names it: `#12` in this repository, `owner/name#12` in another. */
function blockerText(host: FactoryHost, blocker: Blocker): string {
  if (blocker.state === "unreadable") return reviewMessage("note.unreadable");
  return isInRepository(host, blocker) ? `#${blocker.number}` : `${blocker.repository}#${blocker.number}`;
}

/** Returns the note's lines for issue `number`, from the shared reading of its relationships (R-FACTORY-005). */
async function relationshipNote(host: FactoryHost, number: number, body: string): Promise<string[]> {
  const state = await relationshipState(host, number);
  switch (state.kind) {
    case "waiting":
      return [reviewMessage("note.waiting", { issue: number, blockers: state.blockers.map((blocker) => blockerText(host, blocker)).join(", ") })];
    case "broken":
      return [reviewMessage("note.broken", { issue: number, blockers: state.blockers.map((blocker) => blockerText(host, blocker)).join(", ") })];
    case "parent":
      return closesIssue(body, number) ? [reviewMessage("note.parent", { issue: number })] : [];
    default:
      return [];
  }
}

/** The prepare job. */
export async function reviewPrepare(host: FactoryHost, config: RepoConfig, input: { readonly prNumber: number }): Promise<PrepareResult> {
  const number = input.prNumber;
  const view = await host.prs.view(number);
  if (!shouldReview({ headRepository: view.headRepository, baseRepository: host.repository, draft: view.draft, author: view.author, appSlug: host.appSlug })) {
    return { go: false, reason: `pull request #${number} is a draft, a fork, or a bot's` };
  }
  const reviews = await host.prs.reviewBodies(number);
  let specContext = "none";
  let specSource = "none";
  let note: string[] = [];
  const issueNumber = specIssueNumber(view.body);
  if (issueNumber !== undefined) {
    specContext = await implementContext(host, await host.issues.view(issueNumber));
    specSource = `issue #${issueNumber}`;
    note = await relationshipNote(host, issueNumber, view.body);
  }
  const baseSha = await host.git.mergeBase(`origin/${view.baseRef}`, view.headSha);
  // The git diff, not GitHub's file list, because GitHub names only the new path of a rename.
  const paths = await host.git.changedPaths(baseSha, view.headSha);
  const reasons = await ruleReasons(config.doorRules, {
    base: host.git.revision(baseSha),
    head: host.git.revision(view.headSha),
    paths,
  });
  const checks = await waitForChecks(host, number, config.reviewChecks.workflows, config.reviewChecks.timeoutSeconds);
  const info: PrInfo = {
    number,
    headSha: view.headSha,
    branch: view.branch,
    agent: isAgentBranch(view.branch),
    paths,
    labels: view.labels,
    situation: reviews.some((body) => body.includes(REVIEW_MARKER)) ? "followup" : "first",
    addressRounds: countRounds(view.commits),
    prContext: formatPr({ number, title: view.title, body: view.body, author: view.author, branch: view.branch, labels: view.labels }),
    specContext,
    specSource,
    ruleReasons: reasons,
    relationshipNote: note,
    checks,
  };
  return { go: true, info, diff: await host.prs.diff(number) };
}

/** The agent job: runs the reviewer in a trusted checkout, with the pull request's files in `headDir`. */
export async function reviewAgent(
  host: FactoryHost,
  config: RepoConfig,
  input: { readonly info: PrInfo; readonly diffFile: string; readonly headDir: string; readonly outDir: string; readonly runDir: string; readonly cwd?: string },
): Promise<Review> {
  const { info } = input;
  const prompt = loadPrompt("reviewer", {
    ...repoValues(config),
    PR_NUMBER: String(info.number),
    INPUT_DIR: join(input.runDir, "input"),
    DIFF_FILE: input.diffFile,
    HEAD_DIR: input.headDir,
  });
  const result = await host.agent.runForObject(
    agentRequest(config, {
      role: "reviewer",
      situation: info.situation,
      access: "read-only",
      prompt,
      name: `review-${info.number}`,
      addDirs: [input.headDir, input.outDir],
      workspace: {
        dir: input.runDir,
        inputs: {
          "pull-request.md": info.prContext,
          "spec.md": info.specContext,
          "checks.md": formatChecks(info.checks, config.reviewChecks.workflows),
        },
      },
      idleTimeoutSeconds: 600,
      ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
    }),
    "review",
    ReviewSchema,
  );
  return result.output;
}

const DISPATCH_PREFIX = "<!-- factory-dispatch:v1 ";

const DispatchRecordSchema = z.object({ runId: z.string() }).strict();

/** Reports whether the factory already dispatched the addresser for `runId`. Only an unedited marker that the factory's login wrote counts (R-FACTORY-008). */
async function dispatchRecorded(host: FactoryHost, number: number, runId: string): Promise<boolean> {
  return (await host.prs.comments(number)).some((comment) => {
    if (comment.author !== FACTORY_LOGIN || comment.edited) return false;
    const record = DispatchRecordSchema.safeParse(readMarker(DISPATCH_PREFIX, comment.body));
    return record.success && record.data.runId === runId;
  });
}

/** The publish job. `runId` names the review run, so the address flow can download its result and a rerun finds what the run already wrote. */
export async function reviewPublish(
  host: FactoryHost,
  config: RepoConfig,
  input: { readonly info: PrInfo; readonly review: Review; readonly diff: string; readonly runId: string },
): Promise<void> {
  const { info } = input;
  const review = withCheckFindings(input.review, info.checks, config.reviewChecks.workflows);
  // The live labels, not the ones that the prepare job read, so a door that a person added during the review holds.
  const door = classifyDoor({
    ruleReasons: info.ruleReasons,
    paths: info.paths,
    tiers: config.tiers,
    reviewerDoor: review.door.kind,
    reviewerReason: review.door.reason,
    wasOneWay: await isOneWayNow(host, info.number),
  });
  const marker = reviewRunMarker(input.runId);
  const posted = (await host.prs.reviews(info.number)).find((existing) => existing.author === FACTORY_LOGIN && existing.body.includes(marker));
  let reviewUrl = posted?.url;
  if (reviewUrl === undefined) {
    const rendered = renderReview(review, door, visibleLines(input.diff), input.runId, info.relationshipNote);
    reviewUrl = await host.prs.postReview(info.number, { commitId: info.headSha, body: rendered.body, comments: rendered.comments });
    if (reviewUrl === undefined) {
      // GitHub rejects the whole review when one inline comment misses the diff. Keep every finding in the body instead.
      const lines = rendered.comments.map((comment) => `- \`${comment.path}:${comment.line}\` ${comment.body}`);
      const body = lines.length === 0 ? rendered.body : `${rendered.body}\n\n${reviewMessage("fallback.inline")}\n\n${lines.join("\n")}`;
      reviewUrl = await host.prs.postReview(info.number, { commitId: info.headSha, body, comments: [] });
      if (reviewUrl === undefined) {
        throw new Error("GitHub rejected the review twice");
      }
    }
  }
  // This reads the live labels again, so a one-way label that a person added since the first read still wins.
  // Everything from here on uses this door. Only the review, which is already posted, can name the earlier one.
  const finalDoor = await applyReviewDoor(host, info.number, door.door);
  // The factory's own verdict stays out of the review and the labels (R-FACTORY-008). Hidden markers hold it.
  await recordShadow(
    host,
    info.number,
    shadowEntries({ review, door: finalDoor, paths: info.paths, tiers: config.tiers, headSha: info.headSha, reviewUrl, at: new Date().toISOString() }),
  );
  if (!info.agent || actionableFindings(review).length === 0) {
    return;
  }
  if (addressDecision(finalDoor, info.addressRounds) === "needs-human") {
    await applyNeedsHuman(host, info.number);
    return;
  }
  if (await dispatchRecorded(host, info.number, input.runId)) {
    return;
  }
  // Dispatch first, then record it. A crash between the two can dispatch twice, and never skips the dispatch.
  await host.dispatch(WORKFLOW_FILES.address, { pr: String(info.number), review_run: input.runId });
  await host.prs.commentHidden(info.number, writeMarker(DISPATCH_PREFIX, { runId: input.runId }));
}
