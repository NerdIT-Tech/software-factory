// The review flow's jobs. factory-pr-review.yml runs them in order:
//
//   prepare  default token, no model: decide whether to review, run the door
//            rules, wait for the CI checks, and collect what the reviewer reads
//   agent    agent credential, read-only: review the change
//   publish  default token, no model: classify the door, post the review, record
//            the shadow verdicts, set the labels, and dispatch the addresser or
//            hand off to a person

import { join } from "node:path";
import { actionableFindings } from "../address-review/actionable.ts";
import { countRounds } from "../address-review/rounds.ts";
import type { RepoConfig } from "../shared/config.ts";
import type { FactoryHost } from "../shared/host.ts";
import { formatIssue } from "../shared/issue.ts";
import { LABELS } from "../shared/labels.ts";
import { addressDecision, needsHumanEdit, reviewEdit } from "../shared/lifecycle.ts";
import { loadPrompt, repoValues } from "../shared/prompt.ts";
import { agentRequest } from "../shared/runner.ts";
import { recordShadow, shadowEntries } from "../shared/trust-shadow.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";
import { formatChecks, waitForChecks, withCheckFindings, type ChecksSummary } from "./checks.ts";
import { classifyDoor, ruleReasons } from "./door.ts";
import { formatPr, isAgentBranch, shouldReview, specIssueNumber } from "./context.ts";
import { visibleLines } from "./diff.ts";
import { REVIEW_MARKER, renderReview } from "./render.ts";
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
  readonly checks: ChecksSummary;
}

export type PrepareResult = { readonly go: false; readonly reason: string } | { readonly go: true; readonly info: PrInfo; readonly diff: string };

/** What the review run hands to the address flow. */
export interface ReviewArtifact {
  readonly info: PrInfo;
  readonly review: Review;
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
  const issueNumber = specIssueNumber(view.body);
  if (issueNumber !== undefined) {
    specContext = formatIssue(await host.issues.view(issueNumber), { commentsFrom: "factory" });
    specSource = `issue #${issueNumber}`;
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

/** The publish job. `runId` names the review run, so the address flow can download its result. */
export async function reviewPublish(
  host: FactoryHost,
  config: RepoConfig,
  input: { readonly info: PrInfo; readonly review: Review; readonly diff: string; readonly runId: string },
): Promise<void> {
  const { info } = input;
  const review = withCheckFindings(input.review, info.checks, config.reviewChecks.workflows);
  const door = classifyDoor({
    ruleReasons: info.ruleReasons,
    paths: info.paths,
    tiers: config.tiers,
    reviewerDoor: review.door.kind,
    reviewerReason: review.door.reason,
    wasOneWay: info.labels.includes(LABELS.doorOneWay),
  });
  const rendered = renderReview(review, door, visibleLines(input.diff));
  let reviewUrl = await host.prs.postReview(info.number, { commitId: info.headSha, body: rendered.body, comments: rendered.comments });
  if (reviewUrl === undefined) {
    // GitHub rejects the whole review when one inline comment misses the diff. Keep every finding in the body instead.
    const lines = rendered.comments.map((comment) => `- \`${comment.path}:${comment.line}\` ${comment.body}`);
    const body = lines.length === 0 ? rendered.body : `${rendered.body}\n\nInline comments:\n\n${lines.join("\n")}`;
    reviewUrl = await host.prs.postReview(info.number, { commitId: info.headSha, body, comments: [] });
    if (reviewUrl === undefined) {
      throw new Error("GitHub rejected the review twice");
    }
  }
  // The factory's own verdict stays out of the review and the labels (R-FACTORY-008). Hidden markers hold it.
  await recordShadow(
    host,
    info.number,
    shadowEntries({ review, door: door.door, paths: info.paths, tiers: config.tiers, headSha: info.headSha, reviewUrl, at: new Date().toISOString() }),
  );
  const humanReview = door.door === "one-way";
  const edit = reviewEdit(info.labels, door.door, humanReview);
  if (edit.add.length > 0 || edit.remove.length > 0) {
    await host.prs.editLabels(info.number, edit);
  }
  if (!info.agent || actionableFindings(review).length === 0) {
    return;
  }
  if (addressDecision(door.door, info.addressRounds) === "needs-human") {
    const handoff = needsHumanEdit([...info.labels, ...edit.add]);
    if (handoff.add.length > 0) {
      await host.prs.editLabels(info.number, handoff);
    }
    return;
  }
  await host.dispatch(WORKFLOW_FILES.address, { pr: String(info.number), review_run: input.runId });
}
