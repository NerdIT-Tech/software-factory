// The real factory host: the GitHub CLI, the Sandcastle agent runner, and git.
// Each workflow job builds one with the credentials it holds. A job that holds
// no push credential gets a host whose push and create calls throw.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Output, claudeCode, run } from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import type { ZodType } from "zod";
import type { RevisionReader } from "./config.ts";
import { ensureLabels } from "./ensure-labels.ts";
import type { ExecOptions } from "./exec.ts";
import { gh, git as gitIn } from "./gh.ts";
import { AGENT_EMAIL, AGENT_NAME } from "./identity.ts";
import type { AgentRequest, CheckBucket, CheckResult, FactoryHost, PrView } from "./host.ts";
import { parseIssue, type Issue } from "./issue.ts";
import { editArgs, type Edit } from "./lifecycle.ts";

export interface RealHostOptions {
  /** "owner/name". */
  readonly repository: string;
  /** The factory GitHub App's slug, which tells its pull requests from other bots'. */
  readonly appSlug: string;
  /** The GitHub App token that pushes and opens pull requests. Only publish jobs hold it. */
  readonly pushToken?: string;
  /** The ref that dispatched workflows run on. */
  readonly dispatchRef: string;
  /** The local repository that git calls run in. Defaults to the current directory. */
  readonly cwd?: string;
}

const ISSUE_FIELDS = "number,title,body,labels,createdAt,comments";
const PR_FIELDS = "number,title,body,author,headRefName,headRefOid,baseRefName,labels,isDraft,headRepository,headRepositoryOwner,state,commits,files";

/** The most blocker lookups that `issues.list` runs at once. */
const BLOCKER_BATCH_SIZE = 10;

type Json =Record<string, unknown>;

function asRecord(value: unknown): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected an object");
  }
  return value as Json;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Returns git settings that send a token as a header, so it never appears in a command line. */
function authEnv(token: string): Record<string, string> {
  const credentials = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${credentials}`,
  };
}

/** The factory's git identity, for the commits that a publish job writes itself. */
const AGENT_IDENTITY: Record<string, string> = {
  GIT_AUTHOR_NAME: AGENT_NAME,
  GIT_AUTHOR_EMAIL: AGENT_EMAIL,
  GIT_COMMITTER_NAME: AGENT_NAME,
  GIT_COMMITTER_EMAIL: AGENT_EMAIL,
};

function lines(text: string): string[] {
  return text.split("\n").filter((line) => line !== "");
}

const BUCKETS: readonly CheckBucket[] = ["pass", "fail", "pending", "skipping", "cancel"];

function provider(request: AgentRequest) {
  return claudeCode(request.setting.model, {
    effort: request.setting.effort,
    ...(request.addDirs === undefined || request.addDirs.length === 0 ? {} : { extraArgs: ["--add-dir", ...request.addDirs] }),
    maxTurns: request.setting.limits.maxTurns,
    maxBudgetUsd: request.setting.limits.maxBudgetUsd,
    permissionMode: request.permissions.mode,
    config: { permissions: { allow: [...request.permissions.allow], deny: [...request.permissions.deny] } },
  });
}

function common(request: AgentRequest) {
  return {
    agent: provider(request),
    sandbox: noSandbox(),
    prompt: request.prompt,
    name: request.name,
    maxIterations: 1,
    ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
    branchStrategy: { type: "head" } as const,
    ...(request.completionSignals === undefined ? {} : { completionSignal: [...request.completionSignals] }),
    ...(request.idleTimeoutSeconds === undefined ? {} : { idleTimeoutSeconds: request.idleTimeoutSeconds }),
  };
}

export function realHost(options: RealHostOptions): FactoryHost {
  const repository = options.repository;
  const git = (args: readonly string[], extra: ExecOptions = {}) => gitIn(args, { ...extra, ...(options.cwd === undefined ? {} : { cwd: options.cwd }) });
  const pushToken = (): string => {
    if (options.pushToken === undefined || options.pushToken === "") {
      throw new Error("this job holds no push credential");
    }
    return options.pushToken;
  };
  const editIssueOrPr = async (kind: "issue" | "pr", number: number, edit: Edit): Promise<void> => {
    const args = editArgs(edit);
    if (args.length === 0) return;
    await ensureLabels(edit.add);
    await gh([kind, "edit", String(number), ...args]);
  };

  /** The numbers of the open issues that block issue `number`. */
  const openBlockers = async (number: number): Promise<number[]> => {
    const result = await gh(["api", `repos/${repository}/issues/${number}/dependencies/blocked_by`, "--paginate", "--jq", '.[] | select(.state == "open") | .number'], { allowFailure: true });
    return result.exitCode === 0 ? lines(result.stdout).map(Number) : [];
  };
  const withBlockers = async (issue: Issue): Promise<Issue> => ({ ...issue, blockedBy: await openBlockers(issue.number) });

  const revision = (ref: string): RevisionReader => ({
    readFile: async (path) => {
      const result = await git(["show", `${ref}:${path}`], { allowFailure: true });
      return result.exitCode === 0 ? result.stdout : undefined;
    },
    list: async (dir) => {
      const prefix = dir.endsWith("/") ? dir : `${dir}/`;
      const result = await git(["ls-tree", "--name-only", ref, prefix], { allowFailure: true });
      return result.exitCode === 0 ? lines(result.stdout).map((path) => path.slice(prefix.length)).sort() : [];
    },
  });

  return {
    repository,
    appSlug: options.appSlug,
    issues: {
      view: async (number) => withBlockers(parseIssue(JSON.parse((await gh(["issue", "view", String(number), "--json", ISSUE_FIELDS])).stdout))),
      list: async (label) => {
        const { stdout } = await gh(["issue", "list", "--state", "open", "--label", label, "--limit", "200", "--json", ISSUE_FIELDS]);
        // Read blockers in small batches so a large backlog doesn't hit the API's secondary rate limit.
        const entries = list(JSON.parse(stdout));
        const issues: Issue[] = [];
        for (let start = 0; start < entries.length; start += BLOCKER_BATCH_SIZE) {
          const batch = entries.slice(start, start + BLOCKER_BATCH_SIZE);
          issues.push(...(await Promise.all(batch.map((entry) => withBlockers(parseIssue(entry))))));
        }
        return issues;
      },
      setBody: async (number, body) => {
        await gh(["issue", "edit", String(number), "--body-file", "-"], { input: body });
      },
      create: async ({ title, body, labels }) => {
        await ensureLabels(labels);
        const { stdout } = await gh(["issue", "create", "--title", title, "--body-file", "-", ...labels.flatMap((name) => ["--label", name])], { input: body });
        const number = /\/issues\/(\d+)\s*$/.exec(stdout.trim())?.[1];
        if (number === undefined) throw new Error(`gh issue create printed no issue URL: ${stdout.trim()}`);
        return Number(number);
      },
      comment: async (number, body) => {
        await gh(["issue", "comment", String(number), "--body-file", "-"], { input: body });
      },
      editLabels: (number, edit) => editIssueOrPr("issue", number, edit),
      addBlocker: async (number, blocker) => {
        // The dependency API takes the blocker's database id, not its issue number.
        const id = (await gh(["api", `repos/${repository}/issues/${blocker}`, "--jq", ".id"])).stdout.trim();
        await gh(["api", "--method", "POST", `repos/${repository}/issues/${number}/dependencies/blocked_by`, "--input", "-"], { input: JSON.stringify({ issue_id: Number(id) }) });
      },
    },
    prs: {
      view: async (number): Promise<PrView> => {
        const view = asRecord(JSON.parse((await gh(["pr", "view", String(number), "--json", PR_FIELDS])).stdout));
        const owner = str(asRecord(view["headRepositoryOwner"] ?? {})["login"]);
        const name = str(asRecord(view["headRepository"] ?? {})["name"]);
        const state = str(view["state"]);
        return {
          number,
          title: str(view["title"]),
          body: str(view["body"]),
          author: str(asRecord(view["author"] ?? {})["login"]),
          branch: str(view["headRefName"]),
          headSha: str(view["headRefOid"]),
          baseRef: str(view["baseRefName"]),
          labels: list(view["labels"]).map((label) => str(asRecord(label)["name"])),
          draft: view["isDraft"] === true,
          headRepository: `${owner}/${name}`,
          state: state === "MERGED" || state === "CLOSED" ? state : "OPEN",
          commits: list(view["commits"]).map((commit) => `${str(asRecord(commit)["messageHeadline"])}\n${str(asRecord(commit)["messageBody"])}`),
          files: list(view["files"]).map((file) => str(asRecord(file)["path"])),
        };
      },
      diff: async (number) => (await gh(["pr", "diff", String(number)])).stdout,
      reviewBodies: async (number) => lines((await gh(["api", `repos/${repository}/pulls/${number}/reviews`, "--paginate", "--jq", ".[].body | @json"])).stdout).map((line) => String(JSON.parse(line))),
      checks: async (number): Promise<CheckResult[]> => {
        // Exit code 8 means some checks are pending; the JSON is still complete.
        const result = await gh(["pr", "checks", String(number), "--json", "name,workflow,bucket,link"], { allowFailure: true });
        if (result.stdout.trim() === "") return [];
        return list(JSON.parse(result.stdout)).map((entry) => {
          const check = asRecord(entry);
          const bucket = str(check["bucket"]) as CheckBucket;
          return { name: str(check["name"]), workflow: str(check["workflow"]), bucket: BUCKETS.includes(bucket) ? bucket : "pending", link: str(check["link"]) };
        });
      },
      postReview: async (number, review) => {
        const payload = { commit_id: review.commitId, event: "COMMENT", body: review.body, comments: review.comments };
        const result = await gh(["api", "--method", "POST", `repos/${repository}/pulls/${number}/reviews`, "--input", "-"], { input: JSON.stringify(payload), allowFailure: true });
        return result.exitCode === 0;
      },
      editLabels: (number, edit) => editIssueOrPr("pr", number, edit),
      comment: async (number, body) => {
        await gh(["pr", "comment", String(number), "--body-file", "-"], { input: body });
      },
      openForBranch: async (branch) => {
        const { stdout } = await gh(["pr", "list", "--head", branch, "--state", "open", "--json", "number"]);
        return list(JSON.parse(stdout)).map((entry) => Number(asRecord(entry)["number"]));
      },
      create: async ({ head, base, title, body }) => {
        await gh(["pr", "create", "--base", base, "--head", head, "--title", title, "--body-file", "-"], { input: body, env: { GH_TOKEN: pushToken() } });
      },
    },
    git: {
      branchAuthorEmails: async (base, branch) => {
        const result = await gh(["api", `repos/${repository}/compare/${base}...${branch}`, "--jq", "[.commits[].commit.author.email]"], { allowFailure: true });
        if (result.exitCode !== 0) return []; // The branch doesn't exist yet.
        return list(JSON.parse(result.stdout)).filter((email): email is string => typeof email === "string");
      },
      // `--no-renames` lists both sides of a rename, so moving a protected path away still names it.
      changedPaths: async (base, head) => lines((await git(["diff", "--name-only", "--no-renames", `${base}...${head}`])).stdout),
      commitMessages: async (base, head) =>
        (await git(["log", "--format=%B%x00", `${base}..${head}`])).stdout
          .split("\0")
          .map((message) => message.trim())
          .filter((message) => message !== ""),
      mergeBase: async (a, b) => (await git(["merge-base", a, b])).stdout.trim(),
      revision,
      commitFiles: async (branch, message, files) => {
        // A private index builds the tree, so the working tree and the real index stay as they are.
        const dir = mkdtempSync(join(tmpdir(), "factory-index-"));
        const env = { GIT_INDEX_FILE: join(dir, "index") };
        try {
          const parent = (await git(["rev-parse", `refs/heads/${branch}^{commit}`])).stdout.trim();
          await git(["read-tree", parent], { env });
          for (const [path, content] of Object.entries(files)) {
            const blob = (await git(["hash-object", "-w", "--stdin"], { input: content })).stdout.trim();
            await git(["update-index", "--add", "--cacheinfo", `100644,${blob},${path}`], { env });
          }
          const tree = (await git(["write-tree"], { env })).stdout.trim();
          const commit = (await git(["commit-tree", tree, "-p", parent, "-F", "-"], { input: message, env: AGENT_IDENTITY })).stdout.trim();
          await git(["update-ref", `refs/heads/${branch}`, commit, parent]);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      },
      squash: async (base, ref, message) => {
        const tree = (await git(["rev-parse", `refs/heads/${ref}^{tree}`])).stdout.trim();
        const parent = (await git(["rev-parse", `${base}^{commit}`])).stdout.trim();
        const commit = (await git(["commit-tree", tree, "-p", parent, "-F", "-"], { input: message, env: AGENT_IDENTITY })).stdout.trim();
        await git(["update-ref", `refs/heads/${ref}`, commit]);
      },
      push: async (localRef, branch) => {
        await git(["push", "origin", `${localRef}:refs/heads/${branch}`], { env: authEnv(pushToken()) });
      },
    },
    agent: {
      runForText: async (request, tag) => run({ ...common(request), output: Output.string({ tag }) }),
      runForCommits: async (request) => {
        const result = await run(common(request));
        return { commits: result.commits.length, stdout: result.stdout };
      },
      runForObject: async <T>(request: AgentRequest, tag: string, schema: ZodType<T>) => {
        const result = await run({ ...common(request), output: Output.object({ tag, schema, maxRetries: 1 }) });
        return { output: result.output as T };
      },
    },
    dispatch: async (workflow, inputs) => {
      await gh(["workflow", "run", workflow, "--ref", options.dispatchRef, ...Object.entries(inputs).flatMap(([key, value]) => ["-f", `${key}=${value}`])]);
    },
    sleep: (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)),
  };
}
