// Runs each flow's jobs in the order and under the conditions that its
// workflow file uses, against one host. Artifacts pass in memory instead of
// through upload and download steps.

import type { RepoConfig } from "../shared/config.ts";
import { startsFlow } from "../shared/lifecycle.ts";
import { ADDRESS_REF, addressAgent, addressPrepare, addressPublish } from "../address-review/jobs.ts";
import { reviewAgent, reviewPrepare, reviewPublish, type ReviewArtifact } from "../pr-review/jobs.ts";
import { implementAgent, implementClaim, implementNext, implementPublish, implementRecover } from "../implement/jobs.ts";
import { specAgent, specApply, specBlocked, specFetch } from "../spec/jobs.ts";
import type { RunSummary } from "../shared/run-summary.ts";
import type { FakeHost } from "./fake-host.ts";

const RUN_URL = "https://example.invalid/run/1";

/** factory-implement.yml: gate, claim, agent, then publish or recover, then next. */
export async function runImplement(host: FakeHost, config: RepoConfig, trigger: Omit<IssueTrigger, "issue">, artifacts: { readonly runSummary?: RunSummary } = {}): Promise<void> {
  if (!startsFlow("implement", trigger.eventName, trigger.eventLabel)) return;
  const claimed = await implementClaim(host, config);
  if (claimed.picked) {
    let result;
    try {
      result = await implementAgent(host, config, { issue: claimed.issue, notesFile: "notes.md", runDir: "/run/implement" });
    } catch {
      result = undefined;
    }
    if (result === undefined) {
      await implementRecover(host, { issueNumber: claimed.issue.number, runUrl: RUN_URL });
    } else {
      await implementPublish(host, config, { issue: claimed.issue, result, notes: "", runUrl: RUN_URL, ...artifacts });
    }
  }
  await implementNext(host, config);
}

export interface IssueTrigger {
  readonly eventName: "issues" | "workflow_dispatch";
  readonly eventLabel?: string;
  readonly issue: number;
}

/** factory-spec.yml: gate, fetch, agent, then apply or blocked. */
export async function runSpec(host: FakeHost, config: RepoConfig, trigger: IssueTrigger): Promise<void> {
  if (!startsFlow("spec", trigger.eventName, trigger.eventLabel)) return;
  const fetched = await specFetch(host, { issueNumber: trigger.issue });
  if (!fetched.go) return;
  let result;
  try {
    result = await specAgent(host, config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
  } catch {
    await specBlocked(host, { issueNumber: trigger.issue, runUrl: RUN_URL });
    return;
  }
  await specApply(host, { issue: fetched.issue, result });
}

/** The review results that each review run uploaded, by run id. */
const artifacts = new WeakMap<FakeHost, Map<string, ReviewArtifact>>();
let runs = 0;

/** factory-pr-review.yml: prepare, agent, publish. Returns the run id. */
export async function runReview(host: FakeHost, config: RepoConfig, prNumber: number): Promise<string> {
  const runId = String(++runs);
  const prepared = await reviewPrepare(host, config, { prNumber });
  if (!prepared.go) return runId;
  const review = await reviewAgent(host, config, { info: prepared.info, diffFile: "diff.patch", headDir: "pr-head", outDir: "out", runDir: "/run/review" });
  const store = artifacts.get(host) ?? new Map<string, ReviewArtifact>();
  store.set(runId, { info: prepared.info, review });
  artifacts.set(host, store);
  await reviewPublish(host, config, { info: prepared.info, review, diff: prepared.diff, runId });
  return runId;
}

/** factory-address-review.yml: prepare, agent, publish. */
export async function runAddress(host: FakeHost, config: RepoConfig, input: { readonly pr: number; readonly reviewRun: string }): Promise<void> {
  const artifact = artifacts.get(host)?.get(input.reviewRun);
  if (artifact === undefined) throw new Error(`review run ${input.reviewRun} uploaded no result`);
  const prepared = await addressPrepare(host, config, { prNumber: input.pr, artifact });
  if (!prepared.go) return;
  const result = await addressAgent(host, config, { input: prepared.input, headDir: "pr-head", runDir: "/run/address" });
  const committed = host.branches.has(ADDRESS_REF);
  await addressPublish(host, config, { input: prepared.input, stdout: result.stdout, committed, runUrl: RUN_URL });
}
