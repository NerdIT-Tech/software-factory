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
import { needsHumanEdit } from "../shared/lifecycle.ts";
import { loadPrompt, repoValues } from "../shared/prompt.ts";
import { agentRequest } from "../shared/runner.ts";
import { withCheckFindings } from "../pr-review/checks.ts";
import type { ReviewArtifact } from "../pr-review/jobs.ts";
import { actionableFindings, formatFindings } from "./actionable.ts";
import { nextRoundTrailer } from "./rounds.ts";
import { judgeAddress } from "./verdict.ts";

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
        name: `address-${address.number}`,
        completionSignals: ["<promise>COMPLETE</promise>", "<promise>DECLINED</promise>"],
        idleTimeoutSeconds: 600,
        addDirs: [input.headDir],
        workspace: { dir: input.runDir, inputs: { "findings.md": address.findings } },
        ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
      }),
    );
    return { stdout: run.stdout.slice(-MAX_STDOUT) };
  } catch (error) {
    return { stdout: `<promise>DECLINED</promise><reason>${error instanceof Error ? error.message : String(error)}</reason>` };
  }
}

/**
 * The publish job. When the agent committed, the workflow has fetched its
 * commits into the local ADDRESS_REF and `committed` is true.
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
    const view = await host.prs.view(address.number);
    const handoff = needsHumanEdit(view.labels);
    if (handoff.add.length > 0) {
      await host.prs.editLabels(address.number, handoff);
    }
    await host.prs.comment(address.number, `The addresser didn't push a fix, so a person needs to look. ${verdict.reason}\n\nRun: ${input.runUrl}`);
    return;
  }
  if (messages.length > 1) {
    // A round is one commit. Keep the message that carries the round trailer.
    const message = [...messages].reverse().find((text) => text.includes(address.trailer)) ?? messages.at(-1) ?? "";
    await host.git.squash(address.headSha, ADDRESS_REF, message);
  }
  await host.git.push(ADDRESS_REF, address.branch);
  if (verdict.humanReview) {
    await host.prs.editLabels(address.number, { add: [LABELS.humanReview], remove: [] });
  }
  const round = address.trailer.split(": ")[1] ?? "";
  await host.prs.comment(address.number, `The addresser pushed a fix for round ${round}. The next review starts on its own.\n\nRun: ${input.runUrl}`);
}
