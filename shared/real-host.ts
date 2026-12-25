// The real factory host: the GitHub CLI, the Sandcastle agent runner, and git.
// Each workflow job builds one with the credentials it holds. A job that holds
// no push credential gets a host whose push and create calls throw.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Output, claudeCode, run } from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import type { ZodType } from "zod";
import type { RevisionReader } from "./config.ts";
import { ensureLabels } from "./ensure-labels.ts";
import type { ExecOptions } from "./exec.ts";
import { gh, git as gitIn } from "./gh.ts";
import { AGENT_EMAIL, AGENT_NAME } from "./identity.ts";
import type { AgentRequest, Blocker, CheckBucket, CheckResult, CloseReason, FactoryHost, IssueEditHistory, IssueLabelEvent, LabelEvent, LinkedIssue, PrActor, PrComment, PrDecision, PrReview, PrTimes, PrView } from "./host.ts";
import { parseIssue } from "./issue.ts";
import { summarizeTranscript, type RunSummary } from "./run-summary.ts";
import { grantSkills, RUN_SETTING_SOURCES, type SkillGrant } from "./skills.ts";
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
  /** Starts an agent run. Defaults to Sandcastle's `run`; tests pass a stub. */
  readonly runAgent?: typeof run;
}

// The `issueType` field, like `gh issue create --type`, needs GitHub CLI v2.94.0
// or later (R-FACTORY-004). An older `gh` fails with an unknown-field error.
const ISSUE_FIELDS = "number,title,body,labels,issueType,createdAt,comments";
// The other-open-issues list reads no body and no comments, so 100 issues stay small.
const SUMMARY_FIELDS = "number,title,labels,issueType,createdAt";
const PR_FIELDS = "number,title,body,author,headRefName,headRefOid,baseRefName,labels,isDraft,headRepository,headRepositoryOwner,state,commits,files";

/** Reads each review's author, body, and web address. A deleted account and an empty body come back as empty strings. */
const REVIEWS_JQ = '.[] | {author: (.user.login // ""), body: (.body // ""), url: .html_url} | @json';

/** The comments of one pull request. The `$endCursor` variable lets `gh api --paginate` follow the pages. */
const COMMENTS_QUERY = `query($owner: String!, $name: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      comments(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes { id author { __typename login } body createdAt updatedAt lastEditedAt url }
      }
    }
  }
}`;

/**
 * An issue's body edit time, and its title renames and label adds. A title rename doesn't set `lastEditedAt`,
 * so the timeline items carry it. The `$endCursor` variable lets `gh api --paginate` follow the pages.
 */
const EDIT_HISTORY_QUERY = `query($owner: String!, $name: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      lastEditedAt
      timelineItems(first: 100, after: $endCursor, itemTypes: [LABELED_EVENT, RENAMED_TITLE_EVENT]) {
        pageInfo { hasNextPage endCursor }
        nodes {
          __typename
          ... on LabeledEvent { createdAt label { name } actor { __typename } }
          ... on RenamedTitleEvent { createdAt }
        }
      }
    }
  }
}`;

/** Collapses a comment as outdated, so the page shows a one-line stub instead of its body. */
const MINIMIZE_COMMENT_MUTATION = `mutation($id: ID!) {
  minimizeComment(input: { subjectId: $id, classifier: OUTDATED }) {
    minimizedComment { isMinimized }
  }
}`;

/**
 * The required checks on a pull request's head commit. `isRequired` takes the pull request's number,
 * because branch protection can differ by base branch. One page of 100 contexts is the limit.
 */
const REQUIRED_CHECKS_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      commits(last: 1) {
        nodes {
          commit {
            statusCheckRollup {
              contexts(first: 100) {
                pageInfo { hasNextPage }
                nodes {
                  __typename
                  ... on CheckRun { name conclusion status detailsUrl isRequired(pullRequestNumber: $number) checkSuite { workflowRun { workflow { name } } } }
                  ... on StatusContext { context state targetUrl isRequired(pullRequestNumber: $number) }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

type Json = Record<string, unknown>;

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

/** Reads GitHub's `state_reason` for a closed issue. Any value but a known reason, including null, is "other". */
function closeReasonFrom(value: unknown): CloseReason {
  return value === "completed" || value === "not_planned" || value === "duplicate" ? value : "other";
}

/** Reads one issue from GitHub's REST API as the far end of a link. Throws when it lacks the fields the factory needs. */
export function linkedIssueFrom(value: unknown): LinkedIssue {
  const issue = asRecord(value);
  const { number, title, state } = issue;
  const repository = /\/repos\/([^/]+\/[^/]+)$/.exec(str(issue["repository_url"]))?.[1];
  if (typeof number !== "number" || typeof title !== "string" || (state !== "open" && state !== "closed") || repository === undefined) {
    throw new Error("a linked issue needs a number, a title, a state, and a repository_url");
  }
  return {
    repository,
    number,
    title,
    body: str(issue["body"]),
    state,
    closeReason: state === "open" ? undefined : closeReasonFrom(issue["state_reason"]),
  };
}

/**
 * Reads the result of `gh api` on one issue of this repository. A 404, a 410
 * for a deleted issue, or a pull request is no issue. Any other failure throws, so the caller can tell
 * a missing issue from a failed read.
 */
export function foundIssueFrom(exitCode: number, stdout: string): LinkedIssue | undefined {
  if (exitCode !== 0) {
    let status: unknown;
    try {
      status = asRecord(JSON.parse(stdout))["status"];
    } catch {
      status = undefined;
    }
    if (status === "404" || status === "410") return undefined;
    throw new Error(`the issue read failed with exit code ${exitCode}: ${stdout.trim()}`);
  }
  const issue = asRecord(JSON.parse(stdout));
  return issue["pull_request"] === undefined ? linkedIssueFrom(issue) : undefined;
}

/**
 * Reads an issue's Blockers from its blocked-by list and from the Blocker count
 * in the issue's `issue_dependencies_summary`. A listed Blocker the factory
 * can't parse, and each counted Blocker that the list leaves out because the
 * token can't see it, is unreadable. Throws when the count is missing, so a
 * failed read fails the job (R-FACTORY-005).
 */
export function blockersFrom(items: readonly unknown[], issue: unknown): Blocker[] {
  const total = asRecord(asRecord(issue)["issue_dependencies_summary"])["total_blocked_by"];
  if (typeof total !== "number") throw new Error("the issue has no issue_dependencies_summary.total_blocked_by count");
  const listed = items.map((item): Blocker => {
    try {
      return linkedIssueFrom(item);
    } catch {
      return { state: "unreadable" };
    }
  });
  const hidden = Array.from({ length: Math.max(0, total - listed.length) }, (): Blocker => ({ state: "unreadable" }));
  return [...listed, ...hidden];
}

/**
 * Reads one comment node from GitHub's GraphQL API. A bot's login gets the
 * `[bot]` suffix that REST uses, so it matches the login that posts. A comment
 * counts as edited when GraphQL gives an edit time or the update time is later
 * than the creation time, the stricter of the two readings.
 */
export function prCommentFrom(value: unknown): PrComment {
  const node = asRecord(value);
  const { id, body, createdAt, updatedAt, url } = node;
  if (typeof id !== "string" || typeof body !== "string" || typeof createdAt !== "string" || typeof updatedAt !== "string" || typeof url !== "string") {
    throw new Error("a pull request comment needs an id, a body, a createdAt, an updatedAt, and a url");
  }
  const author = node["author"] == null ? undefined : asRecord(node["author"]);
  const login = str(author?.["login"]);
  return {
    id,
    author: author?.["__typename"] === "Bot" ? `${login}[bot]` : login,
    body,
    createdAt,
    edited: node["lastEditedAt"] != null || updatedAt !== createdAt,
    url,
  };
}

/** Reads the actor of one REST review or event. A deleted account has no actor, and it isn't a person. */
function actorFrom(value: unknown): PrActor {
  if (value === null || value === undefined) return { login: "", person: false };
  const account = asRecord(value);
  return { login: str(account["login"]), person: account["type"] === "User" };
}

function requiredTime(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`${what} needs a time`);
  return value;
}

/**
 * Reads a person's decision from REST's reviews and issue events of one pull request.
 * The closer is the last merge event, or else the last close event. Throws when an item lacks a field.
 */
export function prDecisionFrom(reviews: readonly unknown[], events: readonly unknown[]): PrDecision {
  const approvals = reviews.flatMap((value) => {
    const review = asRecord(value);
    if (typeof review["state"] !== "string") throw new Error("a review needs a state");
    return review["state"] === "APPROVED" ? [{ actor: actorFrom(review["user"]), at: requiredTime(review["submitted_at"], "an approving review") }] : [];
  });
  const named = events.map((value) => asRecord(value));
  const last = (kind: string) =>
    named
      .filter((event) => event["event"] === kind)
      .map((event) => ({ actor: actorFrom(event["actor"]), at: requiredTime(event["created_at"], `a ${kind} event`) }))
      .at(-1);
  return { approvals, closedBy: last("merged") ?? last("closed") };
}

/** Returns `value` when it's a time that can be compared. Throws otherwise, because a comparison with an invalid time is always false. */
function comparableTime(value: unknown, what: string): string {
  const time = requiredTime(value, what);
  if (Number.isNaN(Date.parse(time))) throw new Error(`${what} needs a time, not "${time}"`);
  return time;
}

/**
 * Reads an issue's edit history from the pages of the edit history query, one `{ lastEditedAt, nodes }` object per page.
 * Throws when a page has no issue, a node lacks a field, or a time is invalid.
 */
function editHistoryFrom(pages: readonly unknown[]): IssueEditHistory {
  if (pages.length === 0) throw new Error("the edit history read returned no page");
  const records = pages.map((page) => asRecord(page));
  const nodes = records.flatMap((page) => {
    if (!Array.isArray(page["nodes"])) throw new Error("the edit history needs an issue with timeline items");
    return page["nodes"] as unknown[];
  });
  const renamedAt: string[] = [];
  const labelEvents: IssueLabelEvent[] = [];
  for (const value of nodes) {
    const node = asRecord(value);
    const at = comparableTime(node["createdAt"], "a timeline item");
    if (node["__typename"] === "RenamedTitleEvent") renamedAt.push(at);
    if (node["__typename"] === "LabeledEvent") {
      const label = str(asRecord(node["label"])["name"]);
      if (label === "") throw new Error("a label event needs a label name");
      const actor = node["actor"] === null || node["actor"] === undefined ? undefined : str(asRecord(node["actor"])["__typename"]);
      labelEvents.push({ label, actorType: actor === "" ? undefined : actor, at });
    }
  }
  // GitHub sends null when nobody edited the body. The last page is the newest read.
  const edits = records.map((page) => (page["lastEditedAt"] === null ? undefined : comparableTime(page["lastEditedAt"], "the last body edit")));
  return { lastEditedAt: edits.at(-1), renamedAt, labelEvents };
}

/** Reads each label add and remove from REST's issue events of one pull request. Throws when an event lacks a field. */
export function labelEventsFrom(events: readonly unknown[]): LabelEvent[] {
  return events.flatMap((value): LabelEvent[] => {
    const event = asRecord(value);
    if (event["event"] !== "labeled" && event["event"] !== "unlabeled") return [];
    const label = str(asRecord(event["label"])["name"]);
    if (label === "") throw new Error("a label event needs a label name");
    return [{ label, action: event["event"] === "labeled" ? "added" : "removed", actor: actorFrom(event["actor"]), at: requiredTime(event["created_at"], "a label event") }];
  });
}

const FAILED_CONCLUSIONS: readonly string[] = ["FAILURE", "TIMED_OUT", "STARTUP_FAILURE"];

function bucketOf(node: Json): CheckBucket {
  if (node["__typename"] === "StatusContext") {
    return node["state"] === "SUCCESS" ? "pass" : node["state"] === "FAILURE" || node["state"] === "ERROR" ? "fail" : "pending";
  }
  const conclusion = str(node["conclusion"]);
  if (conclusion === "SUCCESS") return "pass";
  if (FAILED_CONCLUSIONS.includes(conclusion)) return "fail";
  if (conclusion === "CANCELLED") return "cancel";
  if (conclusion === "NEUTRAL" || conclusion === "SKIPPED") return "skipping";
  return "pending";
}

/**
 * Reads the required checks from the GraphQL reply of REQUIRED_CHECKS_QUERY. A commit with no
 * rollup has no checks. Throws on an error reply or when the contexts run past one page, so a failing check never hides.
 */
export function requiredChecksFrom(reply: unknown): CheckResult[] {
  const commits = asRecord(asRecord(asRecord(asRecord(asRecord(reply)["data"])["repository"])["pullRequest"])["commits"]);
  const rollup = asRecord(asRecord(list(commits["nodes"])[0])["commit"])["statusCheckRollup"];
  if (rollup === null) return [];
  const contexts = asRecord(asRecord(rollup)["contexts"]);
  if (asRecord(contexts["pageInfo"])["hasNextPage"] === true) throw new Error("the head commit has more than 100 checks, so the required checks can't be read");
  return list(contexts["nodes"])
    .map((value) => asRecord(value))
    .filter((node) => node["isRequired"] === true)
    .map((node) => {
      const workflow = str(asRecord(asRecord(asRecord(node["checkSuite"] ?? {})["workflowRun"] ?? {})["workflow"] ?? {})["name"]);
      return { name: str(node["name"] ?? node["context"]), workflow, bucket: bucketOf(node), link: str(node["detailsUrl"] ?? node["targetUrl"]) };
    });
}

/** Reads the review, close, and merge times from `gh pr view --json closedAt,mergedAt,reviews`. Throws when a field is missing. */
export function prTimesFrom(value: unknown): PrTimes {
  const view = asRecord(value);
  const { closedAt, mergedAt, reviews } = view;
  if (!Array.isArray(reviews) || (closedAt !== null && typeof closedAt !== "string") || (mergedAt !== null && typeof mergedAt !== "string")) {
    throw new Error("a pull request's times need closedAt, mergedAt, and a list of reviews");
  }
  return {
    reviewedAt: reviews.flatMap((review) => {
      const submittedAt = asRecord(review)["submittedAt"];
      return typeof submittedAt === "string" ? [submittedAt] : [];
    }),
    closedAt: setTime(closedAt),
    mergedAt: setTime(mergedAt),
  };
}

/** Treats null and GitHub's zero time as unset. */
function setTime(time: string | null): string | undefined {
  return time === null || time.startsWith("0001-01-01") ? undefined : time;
}

/** Reads the URL of a posted review from GitHub's reply. Falls back to the pull request's URL when the reply has none, because GitHub has already accepted the review. */
export function postedReviewUrlFrom(stdout: string, fallback: string): string {
  try {
    const url = asRecord(JSON.parse(stdout))["html_url"];
    return typeof url === "string" && url !== "" ? url : fallback;
  } catch {
    return fallback;
  }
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

/** Splits the output of a git command that ran with `-z`: paths end in NUL, and git quotes none of them. */
function nulSeparated(text: string): string[] {
  return text.split("\0").filter((path) => path !== "");
}

const BUCKETS: readonly CheckBucket[] = ["pass", "fail", "pending", "skipping", "cancel"];

/** Writes a run's input files and gives it its Skills. A request without a workspace gets neither. */
export async function prepareWorkspace(request: AgentRequest, grant: typeof grantSkills = grantSkills): Promise<SkillGrant | undefined> {
  const workspace = request.workspace;
  if (workspace === undefined) return undefined;
  const inputDir = join(workspace.dir, "input");
  mkdirSync(inputDir, { recursive: true });
  for (const [name, text] of Object.entries(workspace.inputs)) {
    if (name !== basename(name) || name.startsWith(".")) throw new Error(`an input is a plain file name, not "${name}"`);
    writeFileSync(join(inputDir, name), text);
  }
  return grant({ skills: workspace.skills, runDir: workspace.dir, checkouts: [request.cwd ?? process.cwd(), ...(request.addDirs ?? [])] });
}

/** The extra `claude` flags for a request: its added directories, its input directory, and its Skills' plugin folders. */
export function agentArgs(request: AgentRequest, skills?: SkillGrant): string[] {
  const dirs = [...(request.addDirs ?? []), ...(request.workspace === undefined ? [] : [join(request.workspace.dir, "input")])];
  const addDirs = dirs.length === 0 ? [] : ["--add-dir", ...dirs];
  if (skills === undefined) return addDirs;
  const pluginDirs = skills.pluginDirs.flatMap((dir) => ["--plugin-dir", dir]);
  return [...addDirs, "--setting-sources", RUN_SETTING_SOURCES, ...pluginDirs];
}

/** The Claude Code settings for a request: its permissions, and with Skills, the switches that hide every other Skill. */
export function agentConfig(request: AgentRequest, skills?: SkillGrant) {
  const allow = [...request.permissions.allow, ...(skills?.allow ?? [])];
  return {
    permissions: { allow, deny: [...request.permissions.deny] },
    ...(skills === undefined ? {} : { ...skills.settings, enabledPlugins: { ...skills.settings.enabledPlugins }, skillOverrides: { ...skills.settings.skillOverrides } }),
  };
}

function provider(request: AgentRequest, skills: SkillGrant | undefined) {
  const extraArgs = agentArgs(request, skills);
  return claudeCode(request.setting.model, {
    effort: request.setting.effort,
    ...(extraArgs.length === 0 ? {} : { extraArgs }),
    maxTurns: request.setting.limits.maxTurns,
    maxBudgetUsd: request.setting.limits.maxBudgetUsd,
    permissionMode: request.permissions.mode,
    config: agentConfig(request, skills),
  });
}

/** The file in a run's workspace that holds its summary, which the workflows publish. */
export const RUN_SUMMARY_FILE = "run-summary.json";

/** What the host needs from a run to sum it up. A run that the runner stopped has none of it. */
export interface FinishedRun {
  readonly iterations: readonly { readonly sessionId?: string; readonly sessionFilePath?: string }[];
  readonly completionSignal?: string;
}

/** Where Claude Code keeps its session transcripts, one folder per project. */
function claudeProjectsDir(): string {
  return join(process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude"), "projects");
}

const SESSION_ID = /^[A-Za-z0-9-]{1,100}$/;

/**
 * Returns the transcript of one iteration. The runner copies a session only
 * from a sandbox it mounts, and the factory runs without one, so the host
 * also looks for the file that Claude Code wrote, `<projects>/<folder>/<id>.jsonl`.
 */
function transcriptOf(iteration: FinishedRun["iterations"][number], projectsDir: string): string | undefined {
  if (iteration.sessionFilePath !== undefined && existsSync(iteration.sessionFilePath)) return iteration.sessionFilePath;
  const id = iteration.sessionId;
  if (id === undefined || !SESSION_ID.test(id) || !existsSync(projectsDir)) return undefined;
  for (const folder of readdirSync(projectsDir, { withFileTypes: true })) {
    const path = join(projectsDir, folder.name, `${id}.jsonl`);
    if (folder.isDirectory() && existsSync(path)) return path;
  }
  return undefined;
}

/**
 * Runs the agent and always writes its summary (R-FACTORY-006): from the
 * result when the run finishes, and as an unfinished run when the runner
 * throws. The error still reaches the caller.
 */
export async function runRecorded<R extends FinishedRun>(request: AgentRequest, start: () => Promise<R>): Promise<R> {
  let finished: R | undefined;
  try {
    finished = await start();
    return finished;
  } finally {
    writeRunSummary(request, finished);
  }
}

/**
 * Writes `<workspace>/run-summary.json` for a run that has a workspace
 * (R-FACTORY-006). It never throws: a summary that can't be written must not
 * fail a run that succeeded.
 */
export function writeRunSummary(request: AgentRequest, finished: FinishedRun | undefined, projectsDir: string = claudeProjectsDir()): void {
  const workspace = request.workspace;
  if (workspace === undefined) return;
  try {
    const paths = (finished?.iterations ?? []).flatMap((iteration) => transcriptOf(iteration, projectsDir) ?? []);
    const lines = paths.flatMap((path) => readFileSync(path, "utf8").split("\n"));
    const summary: RunSummary = {
      role: request.role,
      name: request.name,
      granted: workspace.skills,
      ...summarizeTranscript(lines, workspace.skills),
      signal: finished?.completionSignal ?? null,
      finished: finished !== undefined,
      transcript: paths.length > 0 ? "read" : "missing",
    };
    mkdirSync(workspace.dir, { recursive: true });
    writeFileSync(join(workspace.dir, RUN_SUMMARY_FILE), `${JSON.stringify(summary, null, 2)}\n`);
  } catch (error) {
    console.error(`couldn't write the run summary: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function common(request: AgentRequest) {
  return {
    agent: provider(request, await prepareWorkspace(request)),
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
  const runAgent = options.runAgent ?? run;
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

  // The REST relationship endpoints. Each failed call throws, so a failed read fails the job (R-FACTORY-005).
  const issuePath = (number: number) => `repos/${repository}/issues/${number}`;
  const getIssue = async (number: number): Promise<Json> => asRecord(JSON.parse((await gh(["api", issuePath(number)])).stdout));
  const getList = async (path: string): Promise<unknown[]> => lines((await gh(["api", path, "--paginate", "--jq", ".[] | @json"])).stdout).map((line) => JSON.parse(line) as unknown);
  /** Links use the database id, not the number, and only within this repository. */
  const databaseId = async (number: number): Promise<number> => {
    const id = (await getIssue(number))["id"];
    if (typeof id !== "number") throw new Error(`issue #${number} has no database id`);
    return id;
  };
  const post = async (path: string, payload: Json): Promise<void> => {
    await gh(["api", "--method", "POST", path, "--input", "-"], { input: JSON.stringify(payload) });
  };

  const revision = (ref: string): RevisionReader => ({
    readFile: async (path) => {
      const result = await git(["show", `${ref}:${path}`], { allowFailure: true });
      return result.exitCode === 0 ? result.stdout : undefined;
    },
    list: async (dir) => {
      const prefix = dir.endsWith("/") ? dir : `${dir}/`;
      const result = await git(["ls-tree", "-z", "--name-only", ref, prefix], { allowFailure: true });
      return result.exitCode === 0 ? nulSeparated(result.stdout).map((path) => path.slice(prefix.length)).sort() : [];
    },
  });

  return {
    repository,
    appSlug: options.appSlug,
    issues: {
      view: async (number) => parseIssue(JSON.parse((await gh(["issue", "view", String(number), "--json", ISSUE_FIELDS])).stdout)),
      list: async (label) => {
        const { stdout } = await gh(["issue", "list", "--state", "open", "--label", label, "--limit", "200", "--json", ISSUE_FIELDS]);
        return list(JSON.parse(stdout)).map(parseIssue);
      },
      listRecentlyUpdated: async (limit) => {
        const args = ["issue", "list", "--state", "open", "--search", "sort:updated-desc", "--limit", String(limit), "--json", SUMMARY_FIELDS];
        return list(JSON.parse((await gh(args)).stdout)).map(parseIssue).map(({ number, title, labels, issueType }) => ({ number, title, labels, issueType }));
      },
      setBody: async (number, body) => {
        await gh(["issue", "edit", String(number), "--body-file", "-"], { input: body });
      },
      setTitle: async (number, title) => {
        await gh(["issue", "edit", String(number), "--title", title]);
      },
      // The REST `type` field, because `gh issue edit` may lack `--type`.
      setIssueType: async (number, issueType) => {
        await gh(["api", "--method", "PATCH", issuePath(number), "--input", "-"], { input: JSON.stringify({ type: issueType }) });
      },
      create: async ({ title, body, labels, issueType }) => {
        await ensureLabels(labels);
        const typeArgs = issueType === undefined ? [] : ["--type", issueType];
        const { stdout } = await gh(["issue", "create", "--title", title, "--body-file", "-", ...labels.flatMap((name) => ["--label", name]), ...typeArgs], { input: body });
        const number = /\/issues\/(\d+)\s*$/.exec(stdout.trim())?.[1];
        if (number === undefined) throw new Error(`gh issue create printed no issue URL: ${stdout.trim()}`);
        return Number(number);
      },
      comment: async (number, body) => {
        await gh(["issue", "comment", String(number), "--body-file", "-"], { input: body });
      },
      close: async (number) => {
        await gh(["issue", "close", String(number), "--reason", "completed"]);
      },
      editLabels: (number, edit) => editIssueOrPr("issue", number, edit),
      find: async (number) => {
        const { exitCode, stdout } = await gh(["api", issuePath(number)], { allowFailure: true });
        return foundIssueFrom(exitCode, stdout);
      },
      editHistory: async (number) => {
        const [owner = "", name = ""] = repository.split("/");
        const args = ["api", "graphql", "--paginate", "-f", `query=${EDIT_HISTORY_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${number}`];
        const pages = (await gh([...args, "--jq", ".data.repository.issue | {lastEditedAt, nodes: .timelineItems.nodes} | @json"])).stdout;
        return editHistoryFrom(lines(pages).map((line): unknown => JSON.parse(line)));
      },
      blockedBy: async (number) => {
        const issue = await getIssue(number);
        return blockersFrom(await getList(`${issuePath(number)}/dependencies/blocked_by`), issue);
      },
      blocking: async (number) => (await getList(`${issuePath(number)}/dependencies/blocking`)).map(linkedIssueFrom),
      parent: async (number) => {
        // The issue says whether it has a parent, so a failed parent read throws instead of reading as "no parent".
        if ((await getIssue(number))["parent_issue_url"] == null) return undefined;
        return linkedIssueFrom(JSON.parse((await gh(["api", `${issuePath(number)}/parent`])).stdout));
      },
      subIssues: async (number) => (await getList(`${issuePath(number)}/sub_issues`)).map(linkedIssueFrom),
      addBlockedBy: async (number, blocker) => {
        await post(`${issuePath(number)}/dependencies/blocked_by`, { issue_id: await databaseId(blocker) });
      },
      addSubIssue: async (number, subIssue) => {
        await post(`${issuePath(number)}/sub_issues`, { sub_issue_id: await databaseId(subIssue) });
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
      reviews: async (number): Promise<PrReview[]> => {
        const stdout = (await gh(["api", `repos/${repository}/pulls/${number}/reviews`, "--paginate", "--jq", REVIEWS_JQ])).stdout;
        return lines(stdout).map((line) => {
          const review = asRecord(JSON.parse(line));
          return { author: str(review["author"]), body: str(review["body"]), url: str(review["url"]) };
        });
      },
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
        return result.exitCode === 0 ? postedReviewUrlFrom(result.stdout, `https://github.com/${repository}/pull/${number}`) : undefined;
      },
      comments: async (number) => {
        const [owner = "", name = ""] = repository.split("/");
        const args = ["api", "graphql", "--paginate", "-f", `query=${COMMENTS_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${number}`];
        const nodes = (await gh([...args, "--jq", ".data.repository.pullRequest.comments.nodes[] | @json"])).stdout;
        return lines(nodes).map((line) => prCommentFrom(JSON.parse(line)));
      },
      times: async (number) => prTimesFrom(JSON.parse((await gh(["pr", "view", String(number), "--json", "closedAt,mergedAt,reviews"])).stdout)),
      decision: async (number) => {
        const page = async (path: string) => lines((await gh(["api", `repos/${repository}/${path}`, "--paginate", "--jq", ".[] | @json"])).stdout).map((line): unknown => JSON.parse(line));
        return prDecisionFrom(await page(`pulls/${number}/reviews`), await page(`issues/${number}/events`));
      },
      labelEvents: async (number) => {
        const events = lines((await gh(["api", `repos/${repository}/issues/${number}/events`, "--paginate", "--jq", ".[] | @json"])).stdout).map((line): unknown => JSON.parse(line));
        return labelEventsFrom(events);
      },
      requiredChecks: async (number) => {
        const [owner = "", name = ""] = repository.split("/");
        const args = ["api", "graphql", "-f", `query=${REQUIRED_CHECKS_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${number}`];
        return requiredChecksFrom(JSON.parse((await gh(args)).stdout));
      },
      editLabels: (number, edit) => editIssueOrPr("pr", number, edit),
      comment: async (number, body) => {
        await gh(["pr", "comment", String(number), "--body-file", "-"], { input: body });
      },
      commentHidden: async (number, body) => {
        const posted = await gh(["api", "--method", "POST", `repos/${repository}/issues/${number}/comments`, "--input", "-"], { input: JSON.stringify({ body }) });
        const id = str(asRecord(JSON.parse(posted.stdout))["node_id"]);
        // The comment is already posted. A failure to collapse it only leaves a blank entry, so it must not fail the job.
        try {
          await gh(["api", "graphql", "-f", `query=${MINIMIZE_COMMENT_MUTATION}`, "-f", `id=${id}`]);
        } catch (error) {
          // The error message holds the program's stderr, which tells a permission failure from a bad id.
          console.warn(`could not collapse comment ${id} on pull request #${number}: ${error instanceof Error ? error.message : String(error)}`);
        }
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
      changedPaths: async (base, head) => nulSeparated((await git(["diff", "-z", "--name-only", "--no-renames", `${base}...${head}`])).stdout),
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
      runForText: async (request, tag) => runRecorded(request, async () => runAgent({ ...(await common(request)), output: Output.string({ tag }) })),
      runForCommits: async (request) => {
        const result = await runRecorded(request, async () => runAgent(await common(request)));
        return { commits: result.commits.length, stdout: result.stdout };
      },
      runForObject: async <T>(request: AgentRequest, tag: string, schema: ZodType<T>) => {
        const result = await runRecorded(request, async () => runAgent({ ...(await common(request)), output: Output.object({ tag, schema, maxRetries: 1 }) }));
        return { output: result.output };
      },
    },
    dispatch: async (workflow, inputs) => {
      await gh(["workflow", "run", workflow, "--ref", options.dispatchRef, ...Object.entries(inputs).flatMap(([key, value]) => ["-f", `${key}=${value}`])]);
    },
    sleep: (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)),
  };
}
