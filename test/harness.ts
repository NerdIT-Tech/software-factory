// Runs each flow's jobs in the order and under the conditions that its
// workflow file uses, against one host. Artifacts pass in memory instead of
// through upload and download steps.

import type { RepoConfig } from "../shared/config.ts";
import type { FactoryHost } from "../shared/host.ts";
import { startsFlow } from "../shared/lifecycle.ts";
import { ADDRESS_REF, addressAgent, addressPrepare, addressPublish } from "../address-review/jobs.ts";
import { reviewAgent, reviewPrepare, reviewPublish, type ReviewArtifact } from "../pr-review/jobs.ts";
import { implementAgent, implementClaim, implementNext, implementPublish, implementRecover } from "../implement/jobs.ts";
import { specAgent, specApply, specBlocked, specFetch } from "../spec/jobs.ts";
import type { FakeHost } from "./fake-host.ts";

const RUN_URL = "https://example.invalid/run/1";

/**
 * Returns the host as an agent job sees it. That job holds no GitHub token, so a call that needs one
 * fails here as it does in the workflow. Local Git commands and the agent runner still work.
 */
function withoutGitHub(host: FactoryHost): FactoryHost {
  const refuse = (member: string): never => {
    throw new Error(`an agent job holds no GitHub token, so it can't use host.${member}`);
  };
  const refuseAll = (member: string): never => new Proxy({}, { get: (_target, name) => refuse(`${member}.${String(name)}`) }) as never;
  return { repository: host.repository, appSlug: host.appSlug, git: host.git, agent: host.agent, issues: refuseAll("issues"), prs: refuseAll("prs"), dispatch: () => refuse("dispatch"), sleep: (seconds) => host.sleep(seconds) };
}

/** factory-implement.yml: gate, claim, agent, then publish or recover, then next. */
export async function runImplement(host: FakeHost, config: RepoConfig, trigger: Omit<IssueTrigger, "issue">, artifacts: { readonly runSummary?: string; readonly notes?: string } = {}): Promise<void> {
  if (!startsFlow("implement", trigger.eventName, trigger.eventLabel)) return;
  const claimed = await implementClaim(host, config);
  if (claimed.picked) {
    let result;
    try {
      result = await implementAgent(withoutGitHub(host), config, { issue: claimed.issue, notesFile: "notes.md", runDir: "/run/implement" });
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
    result = await specAgent(withoutGitHub(host), config, { issue: fetched.issue, relatedIssues: fetched.relatedIssues, runDir: "/run/spec" });
  } catch {
    await specBlocked(host, { issueNumber: trigger.issue, runUrl: RUN_URL });
    return;
  }
  await specApply(host, { config, issue: fetched.issue, result });
}

/** The results that each review run uploaded, by run id. */
interface UploadedReview extends ReviewArtifact {
  readonly diff: string;
}
const artifacts = new WeakMap<FakeHost, Map<string, UploadedReview>>();
let runs = 0;

export interface ReviewRunOptions {
  /** Names the run. A new run gets the next number. */
  readonly runId?: string;
  /** Runs after the agent job and before the publish job, as a person's edit would. */
  readonly beforePublish?: () => void | Promise<void>;
}

/** factory-pr-review.yml: prepare, agent, publish. Returns the run id. */
export async function runReview(host: FakeHost, config: RepoConfig, prNumber: number, options: ReviewRunOptions = {}): Promise<string> {
  const runId = options.runId ?? String(++runs);
  const prepared = await reviewPrepare(host, config, { prNumber });
  if (!prepared.go) return runId;
  const review = await reviewAgent(withoutGitHub(host), config, { info: prepared.info, diffFile: "diff.patch", headDir: "pr-head", outDir: "out", runDir: "/run/review" });
  const store = artifacts.get(host) ?? new Map<string, UploadedReview>();
  store.set(runId, { info: prepared.info, review, diff: prepared.diff });
  artifacts.set(host, store);
  await options.beforePublish?.();
  await reviewPublish(host, config, { info: prepared.info, review, diff: prepared.diff, runId });
  return runId;
}

/** Runs the publish job again for `runId` with the artifacts that the run uploaded, as a rerun of the job does. */
export async function rerunReviewPublish(host: FakeHost, config: RepoConfig, runId: string): Promise<void> {
  const uploaded = artifacts.get(host)?.get(runId);
  if (uploaded === undefined) throw new Error(`review run ${runId} uploaded no result`);
  await reviewPublish(host, config, { info: uploaded.info, review: uploaded.review, diff: uploaded.diff, runId });
}

/** factory-address-review.yml: prepare, agent, publish. */
export async function runAddress(host: FakeHost, config: RepoConfig, input: { readonly pr: number; readonly reviewRun: string }): Promise<void> {
  const artifact = artifacts.get(host)?.get(input.reviewRun);
  if (artifact === undefined) throw new Error(`review run ${input.reviewRun} uploaded no result`);
  const prepared = await addressPrepare(host, config, { prNumber: input.pr, artifact });
  if (!prepared.go) return;
  // Each real run starts in a fresh checkout, so a refused round leaves no commits for the next run.
  host.branches.delete(ADDRESS_REF);
  const result = await addressAgent(withoutGitHub(host), config, { input: prepared.input, headDir: "pr-head", runDir: "/run/address" });
  const committed = host.branches.has(ADDRESS_REF);
  await addressPublish(host, config, { input: prepared.input, stdout: result.stdout, committed, runUrl: RUN_URL });
}
