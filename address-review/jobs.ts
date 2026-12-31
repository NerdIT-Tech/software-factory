// The address flow's jobs. factory-address-review.yml starts only from a
// review's dispatch, and runs:
//
//   prepare  default token, no model: check that the reviewed pull request is
//            still current and has rounds left, and list the findings
//   agent    agent credential, edit access in a token-free checkout: fix them
//   publish  push credential, no model: check the commits and push them
//
// A push by the push credential starts the next review, which counts the
// round from the commit trailer.

import { join } from "node:path";
import type { RepoConfig } from "../shared/config.ts";
import type { FactoryHost } from "../shared/host.ts";
import { LABELS } from "../shared/labels.ts";
import { loadPrompt, repoValues } from "../shared/prompt.ts";
import { runName } from "../shared/run-name.ts";
import { agentRequest } from "../shared/runner.ts";
import { isUneditedFactoryComment } from "../shared/identity.ts";
import { COMPLETE } from "../implement/outcome.ts";
import { withCheckFindings } from "../pr-review/checks.ts";
import { applyHumanReview, applyNeedsHuman } from "../pr-review/labels.ts";
import type { ReviewArtifact } from "../pr-review/jobs.ts";
import { actionableFindings, formatFindings } from "./actionable.ts";
import { addressMessage } from "./messages.ts";
import { nextRoundTrailer } from "./rounds.ts";
import { judgeAddress } from "./verdict.ts";
import { errorText } from "../shared/error-text.ts";

export interface AddressInput {
  readonly number: number;
  readonly branch: string;
  readonly headSha: string;
  readonly findings: string;
  readonly trailer: string;
}

export type AddressPrepareResult = { readonly go: false; readonly reasons: readonly string[] } | { readonly go: true; readonly input: AddressInput };

/** The local ref that holds the addresser's commits in the publish job. */
export const ADDRESS_REF = "address-result";

const MAX_STDOUT = 20_000;

/** The prepare job. `artifact` is the review run's result. */
export async function addressPrepare(
  host: FactoryHost,
  config: RepoConfig,
  input: { readonly prNumber: number; readonly artifact: ReviewArtifact },
): Promise<AddressPrepareResult> {
  const { info } = input.artifact;
  const review = withCheckFindings(input.artifact.review, info.checks, config.reviewChecks.workflows);
  const live = await host.prs.view(input.prNumber);
  const trailer = nextRoundTrailer(info.addressRounds);
  const findings = actionableFindings(review);
  const reasons: string[] = [];
  if (info.number !== input.prNumber) reasons.push("the review belongs to a different pull request");
  if (!info.agent) reasons.push("the pull request isn't an agent pull request");
  if (live.state !== "OPEN") reasons.push("the pull request isn't open");
  if (live.headSha !== info.headSha) reasons.push("the branch changed after the review");
  if (live.labels.includes(LABELS.doorOneWay)) reasons.push("the pull request is a one-way door");
  if (trailer === undefined) reasons.push("the address rounds are spent");
  if (findings.length === 0) reasons.push("the review has nothing to address");
  if (reasons.length > 0 || trailer === undefined) {
    return { go: false, reasons };
  }
  return { go: true, input: { number: info.number, branch: info.branch, headSha: info.headSha, findings: formatFindings(findings), trailer } };
}

/** The agent job: runs the addresser in a trusted checkout, with the branch checked out in `headDir`. */
export async function addressAgent(
  host: FactoryHost,
  config: RepoConfig,
  input: { readonly input: AddressInput; readonly headDir: string; readonly runDir: string; readonly cwd?: string },
): Promise<{ readonly stdout: string }> {
  const address = input.input;
  const prompt = loadPrompt("addresser", {
    ...repoValues(config),
    PR_NUMBER: String(address.number),
    BRANCH: address.branch,
    HEAD_DIR: input.headDir,
    INPUT_DIR: join(input.runDir, "input"),
    ROUND_TRAILER: address.trailer,
  });
  try {
    const run = await host.agent.runForCommits(
      agentRequest(config, {
        role: "addresser",
        access: "edit",
        prompt,
        name: runName("address", address.number),
        completionSignals: [COMPLETE, "<promise>DECLINED</promise>"],
        idleTimeoutSeconds: 600,
        addDirs: [input.headDir],
        workspace: { dir: input.runDir, inputs: { "findings.md": address.findings } },
        ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
      }),
    );
    return { stdout: run.stdout.slice(-MAX_STDOUT) };
  } catch (error) {
    return { stdout: `<promise>DECLINED</promise><reason>${errorText(error)}</reason>` };
  }
}

/** Reports whether the factory already posted an unedited comment that starts with `start` and ends with `end` (R-FACTORY-008). */
async function postedBefore(host: FactoryHost, number: number, start: string, end = ""): Promise<boolean> {
  return (await host.prs.comments(number)).some((comment) => isUneditedFactoryComment(comment) && comment.body.startsWith(start) && comment.body.trimEnd().endsWith(end));
}

/**
 * The publish job. When the agent committed, the workflow has fetched its
 * commits into the local ADDRESS_REF and `committed` is true.
 *
 * It reads the pull request once after the squash, so that a door label, a
 * close, or a new commit since the prepare job stops the push (R-FACTORY-002).
 * A rerun repeats nothing: a round whose trailer is already on the branch is
 * done, and a comment that the factory already posted for the round, or for this
 * run when it stopped, isn't posted again (R-FACTORY-003).
 */
export async function addressPublish(
  host: FactoryHost,
  config: RepoConfig,
  input: { readonly input: AddressInput; readonly stdout: string; readonly committed: boolean; readonly runUrl: string },
): Promise<void> {
  const address = input.input;
  const messages = input.committed ? await host.git.commitMessages(address.headSha, ADDRESS_REF) : [];
  const paths = input.committed ? await host.git.changedPaths(address.headSha, ADDRESS_REF) : [];
  const verdict = judgeAddress({ stdout: input.stdout, messages, paths, trailer: address.trailer }, config.tiers);
  if (!verdict.push) {
    await applyNeedsHuman(host, address.number);
    await host.prs.comment(address.number, `${addressMessage("publish.declined")} ${verdict.reason}\n\n${addressMessage("publish.run", { url: input.runUrl })}`);
    return;
  }
  if (messages.length > 1) {
    // A round is one commit. Keep the message that carries the round trailer.
    const message = [...messages].reverse().find((text) => text.includes(address.trailer)) ?? messages.at(-1) ?? "";
    await host.git.squash(address.headSha, ADDRESS_REF, message);
  }
  const round = address.trailer.split(": ")[1] ?? "";
  const pushedStart = addressMessage("publish.pushed.opening", { round });
  const live = await host.prs.view(address.number);
  // The first run's own push moved the head, so a branch that holds this round's trailer is a finished round.
  const pushed = live.commits.some((message) => message.split("\n").some((line) => line.trimEnd() === address.trailer));
  if (!pushed) {
    const reasons: string[] = [];
    if (live.labels.includes(LABELS.doorOneWay)) reasons.push(addressMessage("publish.stopped.oneWay"));
    if (live.state !== "OPEN") reasons.push(addressMessage("publish.stopped.closed"));
    if (live.headSha !== address.headSha) reasons.push(addressMessage("publish.stopped.moved"));
    if (reasons.length > 0) {
      if (live.state === "OPEN") await applyNeedsHuman(host, address.number);
      const stoppedStart = addressMessage("publish.stopped.opening", { round });
      // A stop doesn't use up the round, so a later run can stop in the same round for another reason. A rerun keeps its run URL.
      const run = `\n\n${addressMessage("publish.run", { url: input.runUrl })}`;
      if (!(await postedBefore(host, address.number, stoppedStart, run))) {
        await host.prs.comment(address.number, `${stoppedStart} ${reasons.join(" ")}${run}`);
      }
      return;
    }
    await host.git.push(ADDRESS_REF, address.branch);
  }
  if (verdict.humanReview) {
    await applyHumanReview(host, address.number);
  }
  if (!(await postedBefore(host, address.number, pushedStart))) {
    await host.prs.comment(address.number, `${pushedStart} ${addressMessage("publish.pushed.next")}\n\n${addressMessage("publish.run", { url: input.runUrl })}`);
  }
}
