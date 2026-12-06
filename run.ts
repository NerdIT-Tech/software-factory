// The command-line entry point that every factory workflow job runs:
//
//   tsx .sandcastle/run.ts <job>
//
// It loads the repository config, builds the real host with the credentials
// the job holds, reads the job's inputs from environment variables and
// artifact files, runs the job, and writes its outputs. Jobs hand results to
// later jobs only through files in OUT_DIR, which the workflow uploads.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addressAgent, addressPrepare, addressPublish, ADDRESS_REF, type AddressInput } from "./address-review/jobs.ts";
import { closeout } from "./closeout/jobs.ts";
import { implementAgent, implementClaim, implementNext, implementPublish, implementRecover, type RunResult } from "./implement/jobs.ts";
import { reviewAgent, reviewPrepare, reviewPublish, type PrInfo } from "./pr-review/jobs.ts";
import { ReviewSchema } from "./pr-review/review-output.ts";
import { config } from "./repo/config.ts";
import { requireEnv, setOutput } from "./shared/env.ts";
import { gh, git } from "./shared/gh.ts";
import { AGENT_EMAIL, AGENT_NAME } from "./shared/identity.ts";
import type { Issue } from "./shared/issue.ts";
import { isFlow, startsFlow } from "./shared/lifecycle.ts";
import { realHost } from "./shared/real-host.ts";
import { specAgent, specApply, specBlocked, specFetch, type SpecResult } from "./spec/jobs.ts";

const host = realHost({
  repository: requireEnv("GITHUB_REPOSITORY"),
  appSlug: process.env["FACTORY_APP_SLUG"] ?? "",
  dispatchRef: config.defaultBranch,
  ...(process.env["APP_TOKEN"] === undefined ? {} : { pushToken: process.env["APP_TOKEN"] }),
});

const outDir = (): string => {
  const dir = requireEnv("OUT_DIR");
  mkdirSync(dir, { recursive: true });
  return dir;
};
const readJson = <T>(name: string): T => JSON.parse(readFileSync(join(outDir(), name), "utf8")) as T;
const writeJson = (name: string, value: unknown): void => writeFileSync(join(outDir(), name), JSON.stringify(value, null, 2));
const number = (name: string): number => {
  const value = Number(requireEnv(name));
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
};

const JOBS: Record<string, () => Promise<void>> = {
  async gate() {
    const flow = requireEnv("FLOW");
    if (!isFlow(flow)) throw new Error(`FLOW must be spec or implement, not "${flow}"`);
    setOutput("go", String(startsFlow(flow, requireEnv("EVENT_NAME"), process.env["EVENT_LABEL"])));
  },

  async identity() {
    setOutput("name", AGENT_NAME);
    setOutput("email", AGENT_EMAIL);
  },

  async "spec:fetch"() {
    const result = await specFetch(host, { issueNumber: number("ISSUE_NUMBER") });
    if (result.go) writeJson("issue.json", result.issue);
    else console.log(`Skipping: ${result.reason}.`);
    setOutput("go", String(result.go));
  },

  async "spec:agent"() {
    const result = await specAgent(host, config, { issue: readJson<Issue>("issue.json"), cwd: process.cwd() });
    writeJson("result.json", result);
  },

  async "spec:apply"() {
    const specBase = process.env["SPEC_BASE"];
    await specApply(host, {
      issue: readJson<Issue>("issue.json"),
      result: readJson<SpecResult>("result.json"),
      ...(specBase === undefined || specBase === "" ? {} : { specBase }),
    });
  },

  async "spec:blocked"() {
    await specBlocked(host, { issueNumber: number("ISSUE_NUMBER"), runUrl: requireEnv("RUN_URL") });
  },

  async "implement:claim"() {
    const result = await implementClaim(host, config);
    if (result.picked) writeJson("issue.json", result.issue);
    setOutput("picked", result.picked ? String(result.issue.number) : "");
    setOutput("branch", result.picked ? result.branch : "");
  },

  async "implement:agent"() {
    const result = await implementAgent(host, config, { issue: readJson<Issue>("issue.json"), notesFile: join(outDir(), "notes.md"), cwd: process.cwd() });
    writeJson("result.json", result);
    setOutput("commits", String(result.commits));
  },

  async "implement:publish"() {
    const issue = readJson<Issue>("issue.json");
    const result = readJson<RunResult>("result.json");
    const bundle = join(outDir(), "branch.bundle");
    if (existsSync(bundle)) {
      await git(["fetch", bundle, `+HEAD:refs/heads/${requireEnv("BRANCH")}`]);
    }
    const notesPath = join(outDir(), "notes.md");
    const notes = existsSync(notesPath) ? readFileSync(notesPath, "utf8") : "";
    await implementPublish(host, config, { issue, result: existsSync(bundle) ? result : { ...result, commits: 0 }, notes, runUrl: requireEnv("RUN_URL") });
  },

  async "implement:recover"() {
    await implementRecover(host, { issueNumber: number("ISSUE_NUMBER"), runUrl: requireEnv("RUN_URL") });
  },

  async "implement:next"() {
    setOutput("queued", String(await implementNext(host, config)));
  },

  async "review:prepare"() {
    // Without the slug, the factory's own pull requests look like another bot's and go unreviewed.
    requireEnv("FACTORY_APP_SLUG");
    const result = await reviewPrepare(host, config, { prNumber: number("PR_NUMBER") });
    if (!result.go) {
      console.log(`Skipping: ${result.reason}.`);
      setOutput("go", "false");
      return;
    }
    writeJson("pr.json", result.info);
    writeFileSync(join(outDir(), "diff.patch"), result.diff);
    setOutput("go", "true");
    setOutput("head_sha", result.info.headSha);
  },

  async "review:agent"() {
    const dir = outDir();
    const review = await reviewAgent(host, config, {
      info: readJson<PrInfo>("pr.json"),
      diffFile: join(dir, "diff.patch"),
      headDir: requireEnv("HEAD_DIR"),
      outDir: dir,
      cwd: process.cwd(),
    });
    writeJson("review.json", review);
  },

  async "review:publish"() {
    await reviewPublish(host, config, {
      info: readJson<PrInfo>("pr.json"),
      review: ReviewSchema.parse(readJson<unknown>("review.json")),
      diff: readFileSync(join(outDir(), "diff.patch"), "utf8"),
      runId: requireEnv("GITHUB_RUN_ID"),
    });
  },

  async "address:prepare"() {
    const reviewRun = requireEnv("REVIEW_RUN");
    if (!/^\d+$/.test(reviewRun)) throw new Error("REVIEW_RUN must be a run id");
    await gh(["run", "download", reviewRun, "--name", "review-result", "--dir", outDir()]);
    const artifact = { info: readJson<PrInfo>("pr.json"), review: ReviewSchema.parse(readJson<unknown>("review.json")) };
    const result = await addressPrepare(host, config, { prNumber: number("PR_NUMBER"), artifact });
    if (!result.go) {
      console.log(`Not addressing: ${result.reasons.join("; ")}.`);
      setOutput("go", "false");
      return;
    }
    writeJson("address.json", result.input);
    setOutput("go", "true");
    setOutput("head_sha", result.input.headSha);
  },

  async "address:agent"() {
    const result = await addressAgent(host, config, { input: readJson<AddressInput>("address.json"), headDir: requireEnv("HEAD_DIR"), cwd: process.cwd() });
    writeJson("address-result.json", result);
  },

  async "address:publish"() {
    const bundle = join(outDir(), "address.bundle");
    const committed = existsSync(bundle);
    if (committed) {
      await git(["fetch", bundle, `+HEAD:refs/heads/${ADDRESS_REF}`]);
    }
    await addressPublish(host, config, {
      input: readJson<AddressInput>("address.json"),
      stdout: readJson<{ stdout: string }>("address-result.json").stdout,
      committed,
      runUrl: requireEnv("RUN_URL"),
    });
  },

  async closeout() {
    console.log(await closeout(host, { prNumber: number("PR_NUMBER"), branch: requireEnv("PR_BRANCH"), merged: requireEnv("PR_MERGED") === "true" }));
  },
};

const name = process.argv[2] ?? "";
const job = JOBS[name];
if (job === undefined) {
  throw new Error(`unknown job "${name}". Jobs: ${Object.keys(JOBS).join(", ")}`);
}
await job();
