// The real host's reads and writes that need no repository. Its git calls are
// tested in `real-host-git.test.ts`.

import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, mock } from "node:test";
import type { AgentRequest, FactoryHost } from "./host.ts";
import type { RealHostOptions } from "./real-host.ts";
import { z } from "zod";
import { agentArgs, agentConfig, blockersFrom, foundIssueFrom, labelEventsFrom, linkedIssueFrom, postedReviewUrlFrom, prCommentFrom, prDecisionFrom, prepareWorkspace, prTimesFrom, realHost, requiredChecksFrom, RUN_SUMMARY_FILE, runRecorded, writeRunSummary } from "./real-host.ts";
import { formatIssue } from "./issue.ts";
import { settingFor } from "./role.ts";
import type { RunSummary } from "./run-summary.ts";
import { LABELS, scopeLabel } from "./labels.ts";
import { withStubGh as runWithStubGh, type PlannedCall } from "./stub-gh.ts";

/** The `jq` filter that `prs.reviews` passes to `gh`. */
const REVIEWS_JQ_ARG = '.[] | {author: (.user.login // ""), body: (.body // ""), url: .html_url} | @json';

let dir = "";

before(() => {
  dir = mkdtempSync(join(tmpdir(), "real-host-"));
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Reads the run summary that the host wrote to `runDir`. */
const readSummary = (runDir: string): RunSummary => JSON.parse(readFileSync(join(runDir, RUN_SUMMARY_FILE), "utf8")) as RunSummary;

// The methods that the host ran in the current `withStubGh` body, and the methods that a body ran while its
// calls went through the stub `gh`. The guard at the end of this file reads the second set.
const invoked = new Set<string>();
const called = new Set<string>();

/** Wraps each method of `real`, so that the file knows which method each test ran. */
function tracked(real: FactoryHost): FactoryHost {
  const wrap = <T extends object>(member: string, methods: T): T =>
    Object.fromEntries(
      Object.entries(methods).map(([name, method]) => [
        name,
        typeof method === "function"
          ? (...args: unknown[]) => {
              invoked.add(`${member}.${name}`);
              return (method as (...args: unknown[]) => unknown)(...args);
            }
          : method,
      ]),
    ) as T;
  return {
    ...real,
    issues: wrap("issues", real.issues),
    prs: wrap("prs", real.prs),
    git: wrap("git", real.git),
    agent: wrap("agent", real.agent),
    dispatch: (...args) => {
      invoked.add("dispatch");
      return real.dispatch(...args);
    },
  };
}

/**
 * Runs the stub `gh`, and counts a method as called only when its body made a call through the stub.
 * The stub records calls per body, not per method, so a body that calls a method with a call through the stub
 * must run only that method.
 */
const withStubGh: typeof runWithStubGh = async (plan, body) => {
  invoked.clear();
  const outcome = await runWithStubGh(plan, body);
  if (outcome.calls.length > 0 && invoked.size > 1) throw new Error(`A stub body ran more than one method: ${[...invoked].join(", ")}`);
  if (outcome.calls.length > 0) for (const name of invoked) called.add(name);
  return outcome;
};

// The query texts are copied here on purpose: a changed query in the host must fail the tests that use them.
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
const EDIT_HISTORY_ARGS = ["api", "graphql", "--paginate", "-f", `query=${EDIT_HISTORY_QUERY}`, "-f", "owner=owner", "-f", "name=repo", "-F", "number=7", "--jq", ".data.repository.issue | {lastEditedAt, nodes: .timelineItems.nodes} | @json"];
const COMMENTS_ARGS = ["api", "graphql", "--paginate", "-f", `query=${COMMENTS_QUERY}`, "-f", "owner=owner", "-f", "name=repo", "-F", "number=7", "--jq", ".data.repository.pullRequest.comments.nodes[] | @json"];
const REQUIRED_CHECKS_ARGS = ["api", "graphql", "-f", `query=${REQUIRED_CHECKS_QUERY}`, "-f", "owner=owner", "-f", "name=repo", "-F", "number=7"];

const hostOptions = { repository: "owner/repo", appSlug: "factory-app", dispatchRef: "main" };
const host = () => tracked(realHost({ ...hostOptions, cwd: dir }));

describe("the real host's relationship reads", () => {
  const api = (number: number, state: string, stateReason: string | null) => ({
    id: 900 + number,
    number,
    title: `issue ${number}`,
    body: null,
    state,
    state_reason: stateReason,
    repository_url: "https://api.github.com/repos/owner/repo",
  });

  const summary = (total: number) => ({ issue_dependencies_summary: { total_blocked_by: total } });

  it("reads a linked issue's repository, state, and close reason", () => {
    assert.deepEqual(linkedIssueFrom(api(4, "closed", "not_planned")), {
      repository: "owner/repo",
      number: 4,
      title: "issue 4",
      body: "",
      state: "closed",
      closeReason: "not_planned",
    });
    assert.equal(linkedIssueFrom(api(5, "open", "reopened")).closeReason, undefined);
    assert.equal(linkedIssueFrom(api(6, "closed", null)).closeReason, "other");
    assert.equal(linkedIssueFrom(api(7, "closed", "reopened")).closeReason, "other");
    assert.equal(linkedIssueFrom({ ...api(8, "closed", null), state_reason: 3 }).closeReason, "other");
  });

  it("throws on a linked issue it can't read", () => {
    assert.throws(() => linkedIssueFrom({ message: "Not Found" }));
  });

  it("counts a Blocker that GitHub counts but doesn't list as unreadable", () => {
    const blockers = blockersFrom([api(4, "open", null)], summary(3));
    assert.deepEqual(
      blockers.map((blocker) => blocker.state),
      ["open", "unreadable", "unreadable"],
    );
  });

  it("throws when GitHub's Blocker count is missing, so a failed read fails the job", () => {
    assert.throws(() => blockersFrom([api(4, "open", null)], {}));
    assert.throws(() => blockersFrom([], { issue_dependencies_summary: {} }));
  });

  it("finds an issue, and reads a missing or deleted issue or a pull request as no issue", () => {
    assert.equal(foundIssueFrom(1, JSON.stringify({ message: "This issue was deleted", status: "410" })), undefined);
    assert.equal(foundIssueFrom(0, JSON.stringify(api(4, "closed", "completed")))?.closeReason, "completed");
    assert.equal(foundIssueFrom(1, JSON.stringify({ message: "Not Found", status: "404" })), undefined);
    assert.equal(foundIssueFrom(0, JSON.stringify({ ...api(5, "open", null), pull_request: { url: "x" } })), undefined);
  });

  it("throws when finding an issue fails for any other reason", () => {
    assert.throws(() => foundIssueFrom(1, JSON.stringify({ message: "Server Error", status: "500" })));
    assert.throws(() => foundIssueFrom(1, ""));
  });

  it("counts a listed Blocker with no readable fields as unreadable", () => {
    assert.deepEqual(blockersFrom([null, {}], summary(2)), [{ state: "unreadable" }, { state: "unreadable" }]);
  });
});

describe("the real host's reads of a closed, merged pull request", () => {
  const node = (overrides: Record<string, unknown> = {}) => ({
    id: "IC_kwDOA",
    author: { __typename: "Bot", login: "github-actions" },
    body: "<!-- factory-shadow:v1 {} -->",
    createdAt: "2026-01-02T03:04:05Z",
    updatedAt: "2026-01-02T03:04:05Z",
    lastEditedAt: null,
    url: "https://github.com/owner/repo/pull/7#issuecomment-1",
    ...overrides,
  });

  it("reads a comment's author, body, creation time, and edit state", () => {
    assert.deepEqual(prCommentFrom(node()), { id: "IC_kwDOA", author: "github-actions[bot]", body: "<!-- factory-shadow:v1 {} -->", createdAt: "2026-01-02T03:04:05Z", edited: false, url: "https://github.com/owner/repo/pull/7#issuecomment-1" });
    assert.equal(prCommentFrom(node({ author: { __typename: "User", login: "a-person" } })).author, "a-person");
    assert.equal(prCommentFrom(node({ author: null })).author, "");
  });

  it("reads a comment as edited when GitHub reports an edit time or a later update time", () => {
    assert.equal(prCommentFrom(node({ lastEditedAt: "2026-01-03T00:00:00Z" })).edited, true);
    assert.equal(prCommentFrom(node({ updatedAt: "2026-01-04T00:00:00Z" })).edited, true);
  });

  it("throws on a comment it can't read", () => {
    assert.throws(() => prCommentFrom({ message: "Bad credentials" }));
  });

  it("reads the review, close, and merge times", () => {
    const times = prTimesFrom({ closedAt: "2026-01-05T00:00:00Z", mergedAt: "2026-01-05T00:00:00Z", reviews: [{ submittedAt: "2026-01-02T00:00:00Z" }, { submittedAt: "2026-01-03T00:00:00Z" }] });
    assert.deepEqual(times, { reviewedAt: ["2026-01-02T00:00:00Z", "2026-01-03T00:00:00Z"], closedAt: "2026-01-05T00:00:00Z", mergedAt: "2026-01-05T00:00:00Z" });
    assert.deepEqual(prTimesFrom({ closedAt: "2026-01-05T00:00:00Z", mergedAt: null, reviews: [] }), { reviewedAt: [], closedAt: "2026-01-05T00:00:00Z", mergedAt: undefined });
  });

  it("throws on times it can't read", () => {
    assert.deepEqual(prTimesFrom({ closedAt: "2026-01-05T00:00:00Z", mergedAt: "0001-01-01T00:00:00Z", reviews: [] }), { reviewedAt: [], closedAt: "2026-01-05T00:00:00Z", mergedAt: undefined });
    assert.throws(() => prTimesFrom({ message: "Not Found" }));
  });

  const user = { login: "a-person", type: "User" };
  const bot = { login: "github-actions[bot]", type: "Bot" };

  it("reads the approving reviews and who merged the pull request", () => {
    const reviews = [
      { user, state: "COMMENTED", submitted_at: "2026-01-02T00:00:00Z" },
      { user, state: "APPROVED", submitted_at: "2026-01-03T00:00:00Z" },
      { user: bot, state: "APPROVED", submitted_at: "2026-01-03T01:00:00Z" },
    ];
    const events = [
      { event: "labeled", actor: user, created_at: "2026-01-02T00:00:00Z", label: { name: "x" } },
      { event: "merged", actor: user, created_at: "2026-01-05T00:00:00Z" },
      { event: "closed", actor: user, created_at: "2026-01-05T00:00:00Z" },
    ];
    assert.deepEqual(prDecisionFrom(reviews, events), {
      approvals: [
        { actor: { login: "a-person", person: true }, at: "2026-01-03T00:00:00Z" },
        { actor: { login: "github-actions[bot]", person: false }, at: "2026-01-03T01:00:00Z" },
      ],
      closedBy: { actor: { login: "a-person", person: true }, at: "2026-01-05T00:00:00Z" },
    });
  });

  it("reads who closed a pull request without merging, and reads no closer for an open one", () => {
    const closed = prDecisionFrom([], [{ event: "closed", actor: bot, created_at: "2026-01-05T00:00:00Z" }]);
    assert.deepEqual(closed.closedBy, { actor: { login: "github-actions[bot]", person: false }, at: "2026-01-05T00:00:00Z" });
    assert.equal(prDecisionFrom([], []).closedBy, undefined);
    assert.equal(prDecisionFrom([], [{ event: "closed", actor: null, created_at: "2026-01-05T00:00:00Z" }]).closedBy?.actor.person, false);
  });

  it("throws on a decision it can't read", () => {
    assert.throws(() => prDecisionFrom([{ message: "Not Found" }], []));
    assert.throws(() => prDecisionFrom([], [{ event: "closed" }]));
  });

  it("reads each label add and remove with its actor", () => {
    const events = [
      { event: "labeled", actor: bot, created_at: "2026-01-02T00:00:00Z", label: { name: "door: two-way" } },
      { event: "unlabeled", actor: user, created_at: "2026-01-03T00:00:00Z", label: { name: "door: two-way" } },
      { event: "labeled", actor: user, created_at: "2026-01-03T00:00:01Z", label: { name: "door: one-way" } },
      { event: "closed", actor: user, created_at: "2026-01-05T00:00:00Z" },
    ];
    assert.deepEqual(labelEventsFrom(events), [
      { label: "door: two-way", action: "added", actor: { login: "github-actions[bot]", person: false }, at: "2026-01-02T00:00:00Z" },
      { label: "door: two-way", action: "removed", actor: { login: "a-person", person: true }, at: "2026-01-03T00:00:00Z" },
      { label: "door: one-way", action: "added", actor: { login: "a-person", person: true }, at: "2026-01-03T00:00:01Z" },
    ]);
    assert.throws(() => labelEventsFrom([{ event: "labeled", actor: user }]));
  });

  const rollup = (nodes: unknown[], hasNextPage = false) => ({
    data: { repository: { pullRequest: { commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { pageInfo: { hasNextPage }, nodes } } } }] } } } },
  });

  it("reads only the required checks from the head commit's rollup", () => {
    const nodes = [
      { __typename: "CheckRun", name: "build", conclusion: "FAILURE", status: "COMPLETED", detailsUrl: "https://example.invalid/1", isRequired: true, checkSuite: { workflowRun: { workflow: { name: "ci" } } } },
      { __typename: "CheckRun", name: "lint", conclusion: "SUCCESS", status: "COMPLETED", detailsUrl: "https://example.invalid/2", isRequired: false, checkSuite: null },
      { __typename: "CheckRun", name: "test", conclusion: "SUCCESS", status: "COMPLETED", detailsUrl: "https://example.invalid/3", isRequired: true, checkSuite: null },
      { __typename: "CheckRun", name: "slow", conclusion: null, status: "IN_PROGRESS", detailsUrl: null, isRequired: true, checkSuite: null },
      { __typename: "StatusContext", context: "legacy", state: "ERROR", targetUrl: "https://example.invalid/4", isRequired: true },
    ];
    assert.deepEqual(requiredChecksFrom(rollup(nodes)), [
      { name: "build", workflow: "ci", bucket: "fail", link: "https://example.invalid/1" },
      { name: "test", workflow: "", bucket: "pass", link: "https://example.invalid/3" },
      { name: "slow", workflow: "", bucket: "pending", link: "" },
      { name: "legacy", workflow: "", bucket: "fail", link: "https://example.invalid/4" },
    ]);
  });

  it("reads no required checks from a commit with no rollup, and throws on a read it can't trust", () => {
    assert.deepEqual(requiredChecksFrom({ data: { repository: { pullRequest: { commits: { nodes: [{ commit: { statusCheckRollup: null } }] } } } } }), []);
    assert.throws(() => requiredChecksFrom(rollup([], true)));
    assert.throws(() => requiredChecksFrom({ errors: [{ message: "Bad credentials" }] }));
  });

  it("reads the URL of a posted review and falls back to the pull request URL", () => {
    assert.equal(postedReviewUrlFrom(JSON.stringify({ id: 1, html_url: "https://github.com/owner/repo/pull/7#pullrequestreview-1" }), "https://github.com/owner/repo/pull/7"), "https://github.com/owner/repo/pull/7#pullrequestreview-1");
    assert.equal(postedReviewUrlFrom("not json", "https://github.com/owner/repo/pull/7"), "https://github.com/owner/repo/pull/7");
    assert.equal(postedReviewUrlFrom(JSON.stringify({ id: 1 }), "https://github.com/owner/repo/pull/7"), "https://github.com/owner/repo/pull/7");
  });
});

describe("the real host's run workspace (R-FACTORY-006)", () => {
  const request: AgentRequest = {
    role: "implementer",
    situation: "default",
    setting: settingFor("implementer", "default"),
    permissions: { mode: "dontAsk", allow: ["Read"], deny: ["Bash(gh:*)"] },
    prompt: "p",
    name: "n",
    addDirs: ["/extra"],
  };
  const grant = {
    pluginDirs: ["/run/plugins/base", "/run/plugins/upstream"],
    allow: ["Skill(upstream:tdd)"],
    settings: { disableBundledSkills: true as const, syncClaudeAiSkills: false as const, syncClaudeAiPlugins: false as const, enabledPlugins: { "x@builtin": false as const }, skillOverrides: { ship: "off" as const } },
  };

  it("loads no plugin and changes no Skill setting without a workspace", async () => {
    assert.equal(await prepareWorkspace(request), undefined);
    assert.deepEqual(agentArgs(request), ["--add-dir", "/extra"]);
    assert.deepEqual(agentConfig(request), { permissions: { allow: ["Read"], deny: ["Bash(gh:*)"] } });
  });

  it("writes each input file and grants the workspace's Skills for the checkout and each added directory", async () => {
    const runDir = join(dir, "run");
    let asked: unknown;
    const result = await prepareWorkspace({ ...request, cwd: "/checkout", workspace: { dir: runDir, inputs: { "issue.md": "# Body" }, skills: ["upstream:tdd"] } }, async (input) => {
      asked = input;
      return grant;
    });
    assert.equal(result, grant);
    assert.deepEqual(asked, { skills: ["upstream:tdd"], runDir, checkouts: ["/checkout", "/extra"] });
    assert.equal(readFileSync(join(runDir, "input", "issue.md"), "utf8"), "# Body");
  });

  it("refuses an input name that is a path", async () => {
    const workspace = { dir: join(dir, "run"), inputs: { "../escape.md": "x" }, skills: [] };
    await assert.rejects(prepareWorkspace({ ...request, workspace }, async () => grant), /plain file name/);
  });

  it("adds the input directory, loads each plugin folder, and hides every other Skill", () => {
    const granted = { ...request, workspace: { dir: "/run", inputs: {}, skills: ["upstream:tdd"] } };
    assert.deepEqual(agentArgs(granted, grant), ["--add-dir", "/extra", "/run/input", "--setting-sources", "project,local", "--plugin-dir", "/run/plugins/base", "--plugin-dir", "/run/plugins/upstream"]);
    assert.deepEqual(agentConfig(granted, grant), {
      permissions: { allow: ["Read", "Skill(upstream:tdd)"], deny: ["Bash(gh:*)"] },
      disableBundledSkills: true,
      syncClaudeAiSkills: false,
      syncClaudeAiPlugins: false,
      enabledPlugins: { "x@builtin": false },
      skillOverrides: { ship: "off" },
    });
  });
});

describe("the real host's run summary (R-FACTORY-006)", () => {
  const base: AgentRequest = {
    role: "implementer",
    situation: "default",
    setting: settingFor("implementer", "default"),
    permissions: { mode: "bypassPermissions", allow: [], deny: [] },
    prompt: "p",
    name: "implement-7",
  };
  const line = JSON.stringify({ type: "assistant", message: { id: "m1", content: [{ type: "tool_use", name: "Skill", input: { skill: "upstream:tdd" } }], usage: { input_tokens: 4, output_tokens: 2 } } });

  it("writes the summary of a run with a workspace into the run directory", () => {
    const runDir = join(dir, "summary-run");
    const session = join(dir, "session.jsonl");
    writeFileSync(session, `${line}\n`);
    writeRunSummary({ ...base, workspace: { dir: runDir, inputs: {}, skills: ["upstream:tdd"] } }, { iterations: [{ sessionFilePath: session }], completionSignal: "<promise>COMPLETE</promise>" });
    assert.deepEqual(readSummary(runDir), {
      role: "implementer",
      name: "implement-7",
      granted: ["upstream:tdd"],
      invoked: ["upstream:tdd"],
      tools: { Skill: 1 },
      turns: 1,
      tokens: { input: 4, output: 2, cacheRead: 0, cacheCreation: 0 },
      signal: "<promise>COMPLETE</promise>",
      finished: true,
      transcript: "read",
    });
  });

  it("finds the transcript that Claude Code wrote for the session when the runner didn't copy one", () => {
    const runDir = join(dir, "summary-by-id");
    const projects = join(dir, "claude-projects");
    const id = "0b7d6f3e-2c4a-4d1b-9a8e-5f6c7d8e9a0b";
    mkdirSync(join(projects, "-home-runner-work-repo"), { recursive: true });
    writeFileSync(join(projects, "-home-runner-work-repo", `${id}.jsonl`), `${line}\n`);
    writeRunSummary({ ...base, workspace: { dir: runDir, inputs: {}, skills: ["upstream:tdd"] } }, { iterations: [{ sessionId: id }] }, projects);
    const summary = readSummary(runDir);
    assert.equal(summary.transcript, "read");
    assert.deepEqual(summary.invoked, ["upstream:tdd"]);
  });

  it("never reads outside the projects folder for a session ID that isn't an ID", () => {
    const runDir = join(dir, "summary-bad-id");
    const projects = join(dir, "claude-projects-2");
    mkdirSync(join(projects, "p"), { recursive: true });
    writeFileSync(join(dir, "outside.jsonl"), `${line}\n`);
    writeRunSummary({ ...base, workspace: { dir: runDir, inputs: {}, skills: ["upstream:tdd"] } }, { iterations: [{ sessionId: "../../outside" }] }, projects);
    assert.equal(readSummary(runDir).transcript, "missing");
  });

  it("says so when the transcript is missing, and still writes the summary", () => {
    const runDir = join(dir, "summary-missing");
    writeRunSummary({ ...base, workspace: { dir: runDir, inputs: {}, skills: [] } }, { iterations: [{ sessionFilePath: join(dir, "nowhere.jsonl") }] });
    const summary = readSummary(runDir);
    assert.equal(summary.transcript, "missing");
    assert.equal(summary.signal, null);
  });

  it("records a run that the runner stops, and still passes on its error", async () => {
    const runDir = join(dir, "summary-thrown");
    const request: AgentRequest = { ...base, workspace: { dir: runDir, inputs: {}, skills: ["upstream:tdd"] } };
    await assert.rejects(runRecorded(request, async () => { throw new Error("idle timeout"); }), /idle timeout/);
    const summary = readSummary(runDir);
    assert.equal(summary.finished, false);
    assert.equal(summary.transcript, "missing");
    assert.deepEqual(summary.granted, ["upstream:tdd"]);
  });

  it("records a finished run and returns its result", async () => {
    const runDir = join(dir, "summary-recorded");
    const session = join(dir, "recorded.jsonl");
    writeFileSync(session, `${line}\n`);
    const result = await runRecorded({ ...base, workspace: { dir: runDir, inputs: {}, skills: ["upstream:tdd"] } }, async () => ({ iterations: [{ sessionFilePath: session }], commits: 2 }));
    assert.equal(result.commits, 2);
    const summary = readSummary(runDir);
    assert.equal(summary.finished, true);
    assert.deepEqual(summary.invoked, ["upstream:tdd"]);
  });

  it("writes a summary from every way the host starts an agent run", async () => {
    const session = join(dir, "every-method.jsonl");
    writeFileSync(session, `${line}\n`);
    const stub = (async () => ({ iterations: [{ sessionFilePath: session }], commits: [], stdout: "", branch: "b", output: { ok: true } })) as unknown as NonNullable<RealHostOptions["runAgent"]>;
    const agent = realHost({ repository: "owner/repo", appSlug: "factory-app", dispatchRef: "main", cwd: dir, runAgent: stub }).agent;
    const methods: Record<string, (request: AgentRequest) => Promise<unknown>> = {
      runForText: (request) => agent.runForText(request, "out"),
      runForCommits: (request) => agent.runForCommits(request),
      runForObject: (request) => agent.runForObject(request, "out", z.object({ ok: z.boolean() })),
    };
    for (const [method, start] of Object.entries(methods)) {
      const runDir = join(dir, `summary-${method}`);
      // The host searches the working directory for Skills. In the checkout, it can hit a file that another process deletes.
      await start({ ...base, cwd: dir, workspace: { dir: runDir, inputs: {}, skills: [] } });
      const summary = readSummary(runDir);
      assert.equal(summary.finished, true, method);
      assert.deepEqual(summary.tools, { Skill: 1 }, method);
    }
  });

  it("writes nothing for a run without a workspace", () => {
    assert.doesNotThrow(() => { writeRunSummary(base, { iterations: [] }); });
  });
});

describe("the real host's issue methods, against a stub gh (R-FACTORY-004, R-FACTORY-005)", () => {
  const ISSUE_FIELDS = "number,title,body,labels,issueType,createdAt,comments";
  const SUMMARY_FIELDS = "number,title,labels,issueType,createdAt";
  const JSON_LINES = [".[] | @json"];

  const issueJson = (number: number, extra: Record<string, unknown> = {}) => ({
    number,
    title: `issue ${number}`,
    body: `body ${number}`,
    labels: [{ name: LABELS.implement }],
    issueType: { name: "Bug" },
    createdAt: "2026-01-02T03:04:05Z",
    comments: [{ body: "first", author: { login: "github-actions" } }, { body: "second", author: { login: "a-person" } }],
    ...extra,
  });
  const issue = (number: number) => ({
    number,
    title: `issue ${number}`,
    body: `body ${number}`,
    labels: [LABELS.implement],
    issueType: "Bug",
    createdAt: "2026-01-02T03:04:05Z",
    comments: [
      { body: "first", author: "github-actions" },
      { body: "second", author: "a-person" },
    ],
  });

  const apiIssue = (number: number, extra: Record<string, unknown> = {}) => ({
    id: 900 + number,
    number,
    title: `issue ${number}`,
    body: `body ${number}`,
    state: "open",
    state_reason: null,
    repository_url: "https://api.github.com/repos/owner/repo",
    ...extra,
  });
  const linked = (number: number) => ({ repository: "owner/repo", number, title: `issue ${number}`, body: `body ${number}`, state: "open", closeReason: undefined });

  const path = (number: number) => `repos/owner/repo/issues/${number}`;
  const readIssue = (number: number, extra: Record<string, unknown> = {}): PlannedCall => ({ args: ["api", path(number)], reply: { stdout: JSON.stringify(apiIssue(number, extra)) } });
  const readList = (suffix: string, items: unknown[]): PlannedCall => ({
    args: ["api", `${path(7)}/${suffix}`, "--paginate", "--jq", ...JSON_LINES],
    reply: { stdout: items.map((item) => JSON.stringify(item)).join("\n") },
  });
  const labelCreate = (name: string, color: string, description: string): PlannedCall => ({ args: ["label", "create", name, "--color", color, "--description", description] });

  it("views an issue", async () => {
    const { result, calls } = await withStubGh([{ args: ["issue", "view", "7", "--json", ISSUE_FIELDS], reply: { stdout: JSON.stringify(issueJson(7)) } }], () => host().issues.view(7));
    assert.deepEqual(result, issue(7));
    assert.deepEqual(calls, [{ args: ["issue", "view", "7", "--json", ISSUE_FIELDS], input: "" }]);
  });

  it("counts a comment whose author.login is github-actions as the factory's", async () => {
    const args = ["issue", "view", "7", "--json", ISSUE_FIELDS];
    const { result } = await withStubGh([{ args, reply: { stdout: JSON.stringify(issueJson(7)) } }], () => host().issues.view(7));
    const text = formatIssue(result, { commentsFrom: "factory" });
    assert.match(text, /\nfirst\n/);
    assert.doesNotMatch(text, /second/);
  });

  it("lists the open issues that carry a label", async () => {
    const args = ["issue", "list", "--state", "open", "--label", LABELS.implement, "--limit", "200", "--json", ISSUE_FIELDS];
    const { result, calls } = await withStubGh([{ args, reply: { stdout: JSON.stringify([issueJson(7), issueJson(8)]) } }], () => host().issues.list(LABELS.implement));
    assert.deepEqual(result, [issue(7), issue(8)]);
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  it("lists the most recently updated open issues without their bodies or comments", async () => {
    const args = ["issue", "list", "--state", "open", "--search", "sort:updated-desc", "--limit", "5", "--json", SUMMARY_FIELDS];
    const { result, calls } = await withStubGh([{ args, reply: { stdout: JSON.stringify([issueJson(7), issueJson(8, { issueType: null })]) } }], () => host().issues.listRecentlyUpdated(5));
    assert.deepEqual(result, [
      { number: 7, title: "issue 7", labels: [LABELS.implement], issueType: "Bug" },
      { number: 8, title: "issue 8", labels: [LABELS.implement], issueType: undefined },
    ]);
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  it("sets an issue's body from standard input", async () => {
    const args = ["issue", "edit", "7", "--body-file", "-"];
    const { result, calls } = await withStubGh([{ args }], () => host().issues.setBody(7, "a new body"));
    assert.equal(result, undefined);
    assert.deepEqual(calls, [{ args, input: "a new body" }]);
  });

  it("sets an issue's title", async () => {
    const args = ["issue", "edit", "7", "--title", "a new title"];
    const { result, calls } = await withStubGh([{ args }], () => host().issues.setTitle(7, "a new title"));
    assert.equal(result, undefined);
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  it("sends a PATCH with the type to the issue's REST path (R-FACTORY-004)", async () => {
    const args = ["api", "--method", "PATCH", "repos/owner/repo/issues/7", "--input", "-"];
    const { result, calls } = await withStubGh([{ args }], () => host().issues.setIssueType(7, "Bug"));
    assert.equal(result, undefined);
    assert.deepEqual(calls, [{ args, input: '{"type":"Bug"}' }]);
  });

  it("creates the factory labels, and then the issue, and returns the new number", async () => {
    const create = ["issue", "create", "--title", "a title", "--body-file", "-", "--label", LABELS.implement, "--label", scopeLabel("shared")];
    const { result, calls } = await withStubGh(
      [
        labelCreate(LABELS.implement, "1d76db", "Factory: queued for the implementer"),
        labelCreate(scopeLabel("shared"), "bfdadc", "Factory: the scope that this Spec targets"),
        { args: create, reply: { stdout: "https://github.com/owner/repo/issues/42\n" } },
      ],
      () => host().issues.create({ title: "a title", body: "a body", labels: [LABELS.implement, scopeLabel("shared")] }),
    );
    assert.equal(result, 42);
    assert.deepEqual(calls, [
      { args: ["label", "create", LABELS.implement, "--color", "1d76db", "--description", "Factory: queued for the implementer"], input: "" },
      { args: ["label", "create", scopeLabel("shared"), "--color", "bfdadc", "--description", "Factory: the scope that this Spec targets"], input: "" },
      { args: create, input: "a body" },
    ]);
  });

  it("creates an issue with an Issue type through --type (R-FACTORY-004)", async () => {
    const create = ["issue", "create", "--title", "a title", "--body-file", "-", "--label", LABELS.implement, "--type", "Bug"];
    const { result, calls } = await withStubGh(
      [labelCreate(LABELS.implement, "1d76db", "Factory: queued for the implementer"), { args: create, reply: { stdout: "https://github.com/owner/repo/issues/43\n" } }],
      () => host().issues.create({ title: "a title", body: "a body", labels: [LABELS.implement], issueType: "Bug" }),
    );
    assert.equal(result, 43);
    assert.deepEqual(calls[1], { args: create, input: "a body" });
  });

  it("closes an issue as completed", async () => {
    const args = ["issue", "close", "7", "--reason", "completed"];
    const { calls } = await withStubGh([{ args }], () => host().issues.close(7));
    assert.deepEqual(calls.map((call) => call.args), [args]);
  });

  it("comments on an issue from standard input", async () => {
    const args = ["issue", "comment", "7", "--body-file", "-"];
    const { result, calls } = await withStubGh([{ args }], () => host().issues.comment(7, "a comment"));
    assert.equal(result, undefined);
    assert.deepEqual(calls, [{ args, input: "a comment" }]);
  });

  it("creates the label to add, and then edits the issue's labels", async () => {
    const edit = ["issue", "edit", "7", "--add-label", LABELS.prOpen, "--remove-label", LABELS.inProgress];
    const { result, calls } = await withStubGh(
      [labelCreate(LABELS.prOpen, "0e8a16", "Factory: a pull request is open for this issue"), { args: edit }],
      () => host().issues.editLabels(7, { add: [LABELS.prOpen], remove: [LABELS.inProgress] }),
    );
    assert.equal(result, undefined);
    assert.deepEqual(calls, [
      { args: ["label", "create", LABELS.prOpen, "--color", "0e8a16", "--description", "Factory: a pull request is open for this issue"], input: "" },
      { args: edit, input: "" },
    ]);
  });

  it("finds an issue through its REST path", async () => {
    const { result, calls } = await withStubGh([readIssue(7)], () => host().issues.find(7));
    assert.deepEqual(result, linked(7));
    assert.deepEqual(calls, [{ args: ["api", path(7)], input: "" }]);
  });

  it("reads an issue's Blockers from its issue and its blocked-by list", async () => {
    const { result, calls } = await withStubGh([readIssue(7, { issue_dependencies_summary: { total_blocked_by: 2 } }), readList("dependencies/blocked_by", [apiIssue(3)])], () => host().issues.blockedBy(7));
    assert.deepEqual(result, [linked(3), { state: "unreadable" }]);
    assert.deepEqual(calls, [
      { args: ["api", path(7)], input: "" },
      { args: ["api", `${path(7)}/dependencies/blocked_by`, "--paginate", "--jq", ...JSON_LINES], input: "" },
    ]);
  });

  it("reads the issues that an issue blocks", async () => {
    const { result, calls } = await withStubGh([readList("dependencies/blocking", [apiIssue(8), apiIssue(9)])], () => host().issues.blocking(7));
    assert.deepEqual(result, [linked(8), linked(9)]);
    assert.deepEqual(calls, [{ args: ["api", `${path(7)}/dependencies/blocking`, "--paginate", "--jq", ...JSON_LINES], input: "" }]);
  });

  it("reads an issue's parent from the issue and the parent's REST path", async () => {
    const parent: PlannedCall = { args: ["api", `${path(7)}/parent`], reply: { stdout: JSON.stringify(apiIssue(2)) } };
    const { result, calls } = await withStubGh([readIssue(7, { parent_issue_url: "https://api.github.com/repos/owner/repo/issues/2" }), parent], () => host().issues.parent(7));
    assert.deepEqual(result, linked(2));
    assert.deepEqual(calls, [
      { args: ["api", path(7)], input: "" },
      { args: ["api", `${path(7)}/parent`], input: "" },
    ]);
  });

  it("reads an issue's sub-issues", async () => {
    const { result, calls } = await withStubGh([readList("sub_issues", [apiIssue(4), apiIssue(5)])], () => host().issues.subIssues(7));
    assert.deepEqual(result, [linked(4), linked(5)]);
    assert.deepEqual(calls, [{ args: ["api", `${path(7)}/sub_issues`, "--paginate", "--jq", ...JSON_LINES], input: "" }]);
  });

  it("reads the Blocker's database id, and then posts it as a Dependency", async () => {
    const post = ["api", "--method", "POST", `${path(7)}/dependencies/blocked_by`, "--input", "-"];
    const { result, calls } = await withStubGh([readIssue(3), { args: post }], () => host().issues.addBlockedBy(7, 3));
    assert.equal(result, undefined);
    assert.deepEqual(calls, [
      { args: ["api", path(3)], input: "" },
      { args: post, input: '{"issue_id":903}' },
    ]);
  });

  it("reads the sub-issue's database id, and then posts it to the parent", async () => {
    const post = ["api", "--method", "POST", `${path(7)}/sub_issues`, "--input", "-"];
    const { result, calls } = await withStubGh([readIssue(4), { args: post }], () => host().issues.addSubIssue(7, 4));
    assert.equal(result, undefined);
    assert.deepEqual(calls, [
      { args: ["api", path(4)], input: "" },
      { args: post, input: '{"sub_issue_id":904}' },
    ]);
  });
});

describe("the real host's pull request methods, against a stub gh", () => {
  const PR_FIELDS = "number,title,body,author,headRefName,headRefOid,baseRefName,labels,isDraft,headRepository,headRepositoryOwner,state,commits,files";
  const JSON_LINES = [".[] | @json"];

  const MINIMIZE_COMMENT_MUTATION = `mutation($id: ID!) {
  minimizeComment(input: { subjectId: $id, classifier: OUTDATED }) {
    minimizedComment { isMinimized }
  }
}`;

  const prJson = {
    number: 7,
    title: "a title",
    body: "a body",
    author: { login: "a-person" },
    headRefName: "agent/issue-3",
    headRefOid: "abc123",
    baseRefName: "main",
    labels: [{ name: LABELS.prOpen }, { name: "other" }],
    isDraft: true,
    headRepository: { name: "repo" },
    headRepositoryOwner: { login: "owner" },
    state: "MERGED",
    commits: [
      { messageHeadline: "feat: one", messageBody: "why one" },
      { messageHeadline: "fix: two", messageBody: "" },
    ],
    files: [{ path: "a.ts" }, { path: "b/c.ts" }],
  };

  it("views a pull request", async () => {
    const args = ["pr", "view", "7", "--json", PR_FIELDS];
    const { result, calls } = await withStubGh([{ args, reply: { stdout: JSON.stringify(prJson) } }], () => host().prs.view(7));
    assert.deepEqual(result, {
      number: 7,
      title: "a title",
      body: "a body",
      author: "a-person",
      branch: "agent/issue-3",
      headSha: "abc123",
      baseRef: "main",
      labels: [LABELS.prOpen, "other"],
      draft: true,
      headRepository: "owner/repo",
      state: "MERGED",
      commits: ["feat: one\nwhy one", "fix: two\n"],
      files: ["a.ts", "b/c.ts"],
    });
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  it("reads a pull request's diff", async () => {
    const args = ["pr", "diff", "7"];
    const { result, calls } = await withStubGh([{ args, reply: { stdout: "diff --git a/a.ts b/a.ts\n" } }], () => host().prs.diff(7));
    assert.equal(result, "diff --git a/a.ts b/a.ts\n");
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  it("reads the body of each review through the paginated reviews path", async () => {
    const args = ["api", "repos/owner/repo/pulls/7/reviews", "--paginate", "--jq", ".[].body | @json"];
    const stdout = `${JSON.stringify("first\nreview")}\n${JSON.stringify("")}\n`;
    const { result, calls } = await withStubGh([{ args, reply: { stdout } }], () => host().prs.reviewBodies(7));
    assert.deepEqual(result, ["first\nreview", ""]);
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  describe("reviews", () => {
    const args = ["api", "repos/owner/repo/pulls/7/reviews", "--paginate", "--jq", REVIEWS_JQ_ARG];
    const entry = (author: string, body: string, n: number) => ({ author, body, url: `https://github.com/owner/repo/pull/7#pullrequestreview-${n}` });

    it("reads the author, body, and web address of each review", async () => {
      const stdout = `${JSON.stringify(entry("github-actions[bot]", "first\nreview", 1))}\n${JSON.stringify(entry("", "", 2))}\n`;
      const { result, calls } = await withStubGh([{ args, reply: { stdout } }], () => host().prs.reviews(7));
      assert.deepEqual(result, [entry("github-actions[bot]", "first\nreview", 1), entry("", "", 2)]);
      assert.deepEqual(calls, [{ args, input: "" }]);
    });

    it("returns the reviews from every page", async () => {
      const stdout = [entry("a-person", "one", 1), entry("a-person", "two", 2), entry("github-actions[bot]", "three", 3)].map((item) => JSON.stringify(item)).join("\n");
      const { result, calls } = await withStubGh([{ args, reply: { stdout } }], () => host().prs.reviews(7));
      assert.deepEqual(
        result.map((review) => review.body),
        ["one", "two", "three"],
      );
      assert.ok(calls[0]?.args.includes("--paginate"));
    });
  });

  describe("checks", () => {
    const args = ["pr", "checks", "7", "--json", "name,workflow,bucket,link"];
    const entries = [
      { name: "build", workflow: "ci", bucket: "pass", link: "https://example.invalid/1" },
      { name: "test", workflow: "ci", bucket: "pending", link: "https://example.invalid/2" },
      { name: "odd", workflow: "ci", bucket: "unknown", link: "" },
    ];
    const checks = [entries[0], entries[1], { ...entries[2], bucket: "pending" }];

    it("reads the checks of a pull request", async () => {
      const { result, calls } = await withStubGh([{ args, reply: { stdout: JSON.stringify(entries) } }], () => host().prs.checks(7));
      assert.deepEqual(result, checks);
      assert.deepEqual(calls, [{ args, input: "" }]);
    });

    it("reads complete JSON from a call that exits with code 8 for pending checks", async () => {
      const { result } = await withStubGh([{ args, reply: { stdout: JSON.stringify(entries), exitCode: 8 } }], () => host().prs.checks(7));
      assert.deepEqual(result, checks);
    });

    it("reads no checks from empty standard output", async () => {
      const { result, calls } = await withStubGh([{ args, reply: { stderr: "no checks reported", exitCode: 1 } }], () => host().prs.checks(7));
      assert.deepEqual(result, []);
      assert.deepEqual(calls, [{ args, input: "" }]);
    });
  });

  describe("postReview", () => {
    const args = ["api", "--method", "POST", "repos/owner/repo/pulls/7/reviews", "--input", "-"];
    const review = { commitId: "abc123", body: "a summary", comments: [{ path: "a.ts", line: 4, side: "RIGHT" as const, body: "a finding" }] };
    const payload = JSON.stringify({ commit_id: "abc123", event: "COMMENT", body: "a summary", comments: [{ path: "a.ts", line: 4, side: "RIGHT", body: "a finding" }] });

    it("posts the review as JSON on standard input, and returns the URL in the reply", async () => {
      const reply = { stdout: JSON.stringify({ html_url: "https://github.com/owner/repo/pull/7#pullrequestreview-1" }) };
      const { result, calls } = await withStubGh([{ args, reply }], () => host().prs.postReview(7, review));
      assert.equal(result, "https://github.com/owner/repo/pull/7#pullrequestreview-1");
      assert.deepEqual(calls, [{ args, input: payload }]);
    });

    it("falls back to the pull request's URL when the reply has no URL", async () => {
      const { result, calls } = await withStubGh([{ args, reply: { stdout: "{}" } }], () => host().prs.postReview(7, review));
      assert.equal(result, "https://github.com/owner/repo/pull/7");
      assert.deepEqual(calls, [{ args, input: payload }]);
    });

    it("returns undefined for a review that GitHub rejects", async () => {
      const { result, calls } = await withStubGh([{ args, reply: { stdout: JSON.stringify({ message: "Unprocessable Entity" }), exitCode: 1 } }], () => host().prs.postReview(7, review));
      assert.equal(result, undefined);
      assert.deepEqual(calls, [{ args, input: payload }]);
    });
  });

  it("reads a pull request's comments through the paginated comments query", async () => {
    const args = ["api", "graphql", "--paginate", "-f", `query=${COMMENTS_QUERY}`, "-f", "owner=owner", "-f", "name=repo", "-F", "number=7", "--jq", ".data.repository.pullRequest.comments.nodes[] | @json"];
    const node = { id: "IC_1", author: { __typename: "Bot", login: "factory-app" }, body: "a comment", createdAt: "2026-01-02T03:04:05Z", updatedAt: "2026-01-02T03:04:05Z", lastEditedAt: null, url: "https://github.com/owner/repo/pull/7#issuecomment-1" };
    const { result, calls } = await withStubGh([{ args, reply: { stdout: `${JSON.stringify(node)}\n` } }], () => host().prs.comments(7));
    assert.deepEqual(result, [{ id: "IC_1", author: "factory-app[bot]", body: "a comment", createdAt: "2026-01-02T03:04:05Z", edited: false, url: "https://github.com/owner/repo/pull/7#issuecomment-1" }]);
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  it("reads the review, close, and merge times", async () => {
    const args = ["pr", "view", "7", "--json", "closedAt,mergedAt,reviews"];
    const stdout = JSON.stringify({ closedAt: "2026-01-05T00:00:00Z", mergedAt: "2026-01-05T00:00:00Z", reviews: [{ submittedAt: "2026-01-02T00:00:00Z" }] });
    const { result, calls } = await withStubGh([{ args, reply: { stdout } }], () => host().prs.times(7));
    assert.deepEqual(result, { reviewedAt: ["2026-01-02T00:00:00Z"], closedAt: "2026-01-05T00:00:00Z", mergedAt: "2026-01-05T00:00:00Z" });
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  it("reads a decision from the paginated reviews and events", async () => {
    const reviews: PlannedCall = {
      args: ["api", "repos/owner/repo/pulls/7/reviews", "--paginate", "--jq", ...JSON_LINES],
      reply: { stdout: `${JSON.stringify({ user: { login: "a-person", type: "User" }, state: "APPROVED", submitted_at: "2026-01-03T00:00:00Z" })}\n` },
    };
    const events: PlannedCall = {
      args: ["api", "repos/owner/repo/issues/7/events", "--paginate", "--jq", ...JSON_LINES],
      reply: { stdout: `${JSON.stringify({ event: "merged", actor: { login: "a-person", type: "User" }, created_at: "2026-01-05T00:00:00Z" })}\n` },
    };
    const { result, calls } = await withStubGh([reviews, events], () => host().prs.decision(7));
    assert.deepEqual(result, {
      approvals: [{ actor: { login: "a-person", person: true }, at: "2026-01-03T00:00:00Z" }],
      closedBy: { actor: { login: "a-person", person: true }, at: "2026-01-05T00:00:00Z" },
    });
    assert.deepEqual(calls, [
      { args: reviews.args, input: "" },
      { args: events.args, input: "" },
    ]);
  });

  it("reads the label events from the paginated events path", async () => {
    const args = ["api", "repos/owner/repo/issues/7/events", "--paginate", "--jq", ...JSON_LINES];
    const stdout = `${JSON.stringify({ event: "labeled", actor: { login: "factory-app[bot]", type: "Bot" }, created_at: "2026-01-02T00:00:00Z", label: { name: LABELS.prOpen } })}\n`;
    const { result, calls } = await withStubGh([{ args, reply: { stdout } }], () => host().prs.labelEvents(7));
    assert.deepEqual(result, [{ label: LABELS.prOpen, action: "added", actor: { login: "factory-app[bot]", person: false }, at: "2026-01-02T00:00:00Z" }]);
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  it("reads the required checks through the GraphQL query", async () => {
    const args = ["api", "graphql", "-f", `query=${REQUIRED_CHECKS_QUERY}`, "-f", "owner=owner", "-f", "name=repo", "-F", "number=7"];
    const nodes = [
      { __typename: "CheckRun", name: "build", conclusion: "FAILURE", status: "COMPLETED", detailsUrl: "https://example.invalid/1", isRequired: true, checkSuite: { workflowRun: { workflow: { name: "ci" } } } },
      { __typename: "CheckRun", name: "lint", conclusion: "SUCCESS", status: "COMPLETED", detailsUrl: "https://example.invalid/2", isRequired: false, checkSuite: null },
    ];
    const reply = { data: { repository: { pullRequest: { commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { pageInfo: { hasNextPage: false }, nodes } } } }] } } } } };
    const { result, calls } = await withStubGh([{ args, reply: { stdout: JSON.stringify(reply) } }], () => host().prs.requiredChecks(7));
    assert.deepEqual(result, [{ name: "build", workflow: "ci", bucket: "fail", link: "https://example.invalid/1" }]);
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  it("creates the label to add, and then edits the pull request's labels", async () => {
    const edit = ["pr", "edit", "7", "--add-label", LABELS.prOpen, "--remove-label", LABELS.inProgress];
    const { result, calls } = await withStubGh(
      [{ args: ["label", "create", LABELS.prOpen, "--color", "0e8a16", "--description", "Factory: a pull request is open for this issue"] }, { args: edit }],
      () => host().prs.editLabels(7, { add: [LABELS.prOpen], remove: [LABELS.inProgress] }),
    );
    assert.equal(result, undefined);
    assert.deepEqual(calls, [
      { args: ["label", "create", LABELS.prOpen, "--color", "0e8a16", "--description", "Factory: a pull request is open for this issue"], input: "" },
      { args: edit, input: "" },
    ]);
  });

  it("comments on a pull request from standard input", async () => {
    const args = ["pr", "comment", "7", "--body-file", "-"];
    const { result, calls } = await withStubGh([{ args }], () => host().prs.comment(7, "a comment"));
    assert.equal(result, undefined);
    assert.deepEqual(calls, [{ args, input: "a comment" }]);
  });

  describe("commentHidden", () => {
    const post = ["api", "--method", "POST", "repos/owner/repo/issues/7/comments", "--input", "-"];
    const minimize = ["api", "graphql", "-f", `query=${MINIMIZE_COMMENT_MUTATION}`, "-f", "id=IC_node"];
    const posted: PlannedCall = { args: post, reply: { stdout: JSON.stringify({ node_id: "IC_node" }) } };

    it("posts the comment, and then collapses it by its node id", async () => {
      const { result, calls } = await withStubGh([posted, { args: minimize }], () => host().prs.commentHidden(7, "a hidden comment"));
      assert.equal(result, undefined);
      assert.deepEqual(calls, [
        { args: post, input: '{"body":"a hidden comment"}' },
        { args: minimize, input: "" },
      ]);
    });

    it("warns with the comment ID and the pull request number when the collapse fails, and doesn't throw", async () => {
      const warn = mock.method(console, "warn", () => {});
      try {
        const { calls } = await withStubGh([posted, { args: minimize, reply: { stderr: "forbidden", exitCode: 1 } }], () => host().prs.commentHidden(7, "a hidden comment"));
        assert.equal(calls.length, 2);
        assert.equal(warn.mock.callCount(), 1);
        const message = String(warn.mock.calls[0]?.arguments[0]);
        assert.match(message, /IC_node/);
        assert.match(message, /#7/);
        assert.match(message, /forbidden/);
      } finally {
        warn.mock.restore();
      }
    });
  });

  it("lists the open pull requests for a branch", async () => {
    const args = ["pr", "list", "--head", "agent/issue-3", "--state", "open", "--json", "number"];
    const { result, calls } = await withStubGh([{ args, reply: { stdout: JSON.stringify([{ number: 7 }, { number: 9 }]) } }], () => host().prs.openForBranch("agent/issue-3"));
    assert.deepEqual(result, [7, 9]);
    assert.deepEqual(calls, [{ args, input: "" }]);
  });

  describe("create", () => {
    const args = ["pr", "create", "--base", "main", "--head", "agent/issue-3", "--title", "a title", "--body-file", "-"];
    const input = { head: "agent/issue-3", base: "main", title: "a title", body: "a body" };

    it("opens the pull request with the push token as GH_TOKEN", async () => {
      const pushing = tracked(realHost({ ...hostOptions, cwd: dir, pushToken: "push-token" }));
      const { result, calls, tokens } = await withStubGh([{ args }], () => pushing.prs.create(input));
      assert.equal(result, undefined);
      assert.deepEqual(calls, [{ args, input: "a body" }]);
      assert.deepEqual(tokens, ["push-token"]);
    });

    for (const [name, pushToken] of [["no push token", undefined], ["an empty push token", ""]] as const) {
      it(`throws before it calls gh for a host with ${name}`, async () => {
        const options: RealHostOptions = { repository: "owner/repo", appSlug: "factory-app", dispatchRef: "main", cwd: dir, ...(pushToken === undefined ? {} : { pushToken }) };
        const { calls } = await withStubGh([], async () => {
          await assert.rejects(realHost(options).prs.create(input), /no push credential/);
        });
        assert.deepEqual(calls, []);
      });
    }
  });
});

describe("the real host's git read and dispatch, against a stub gh", () => {
  const compare = ["api", "repos/owner/repo/compare/main...agent/issue-3", "--jq", "[.commits[].commit.author.email]"];

  it("reads the author emails of the commits that the branch adds", async () => {
    const { result, calls } = await withStubGh([{ args: compare, reply: { stdout: JSON.stringify(["a@example.com", null, "b@example.com"]) } }], () => host().git.branchAuthorEmails("main", "agent/issue-3"));
    assert.deepEqual(result, ["a@example.com", "b@example.com"]);
    assert.deepEqual(calls, [{ args: compare, input: "" }]);
  });

  it("reads no emails when the compare call fails because the branch doesn't exist", async () => {
    const { result, calls } = await withStubGh([{ args: compare, reply: { stdout: JSON.stringify({ message: "Not Found" }), exitCode: 1 } }], () => host().git.branchAuthorEmails("main", "agent/issue-3"));
    assert.deepEqual(result, []);
    assert.deepEqual(calls, [{ args: compare, input: "" }]);
  });

  it("dispatches a workflow on the dispatch ref, with one -f pair for each input in order", async () => {
    const args = ["workflow", "run", "implement.yml", "--ref", "main", "-f", "issue=7", "-f", "attempt=2"];
    const { result, calls } = await withStubGh([{ args }], () => host().dispatch("implement.yml", { issue: "7", attempt: "2" }));
    assert.equal(result, undefined);
    assert.deepEqual(calls, [{ args, input: "" }]);
  });
});

describe("the real host's paginated reads, against a stub gh", () => {
  const JSON_LINES = [".[] | @json"];
  const path = "repos/owner/repo/issues/7";
  const apiIssue = (number: number, extra: Record<string, unknown> = {}) => ({
    id: 900 + number,
    number,
    title: `issue ${number}`,
    body: "",
    state: "open",
    state_reason: null,
    repository_url: "https://api.github.com/repos/owner/repo",
    ...extra,
  });
  const linked = (number: number) => ({ repository: "owner/repo", number, title: `issue ${number}`, body: "", state: "open", closeReason: undefined });

  /** The standard output of `gh api --paginate --jq`, which prints the lines of each page in order. */
  const pages = (...each: unknown[][]) => each.map((items) => items.map((item) => JSON.stringify(item)).join("\n")).join("\n");

  const user = { login: "a-person", type: "User" };

  it("returns the Blockers from every page of the blocked-by list", async () => {
    const list: PlannedCall = { args: ["api", `${path}/dependencies/blocked_by`, "--paginate", "--jq", ...JSON_LINES], reply: { stdout: pages([apiIssue(3), apiIssue(4)], [apiIssue(5)]) } };
    const issue: PlannedCall = { args: ["api", path], reply: { stdout: JSON.stringify(apiIssue(7, { issue_dependencies_summary: { total_blocked_by: 3 } })) } };
    const { result, calls } = await withStubGh([issue, list], () => host().issues.blockedBy(7));
    assert.deepEqual(result, [linked(3), linked(4), linked(5)]);
    assert.ok(calls[1]?.args.includes("--paginate"));
    assert.deepEqual(calls[1]?.args, list.args);
  });

  it("returns the blocked issues from every page of the blocking list", async () => {
    const list: PlannedCall = { args: ["api", `${path}/dependencies/blocking`, "--paginate", "--jq", ...JSON_LINES], reply: { stdout: pages([apiIssue(8)], [apiIssue(9), apiIssue(10)]) } };
    const { result, calls } = await withStubGh([list], () => host().issues.blocking(7));
    assert.deepEqual(result, [linked(8), linked(9), linked(10)]);
    assert.deepEqual(calls, [{ args: list.args, input: "" }]);
    assert.ok(calls[0]?.args.includes("--paginate"));
  });

  it("returns the sub-issues from every page of the sub-issue list", async () => {
    const list: PlannedCall = { args: ["api", `${path}/sub_issues`, "--paginate", "--jq", ...JSON_LINES], reply: { stdout: pages([apiIssue(4), apiIssue(5)], [apiIssue(6)]) } };
    const { result, calls } = await withStubGh([list], () => host().issues.subIssues(7));
    assert.deepEqual(result, [linked(4), linked(5), linked(6)]);
    assert.deepEqual(calls, [{ args: list.args, input: "" }]);
    assert.ok(calls[0]?.args.includes("--paginate"));
  });

  it("returns the review bodies from every page of the reviews", async () => {
    const args = ["api", "repos/owner/repo/pulls/7/reviews", "--paginate", "--jq", ".[].body | @json"];
    const { result, calls } = await withStubGh([{ args, reply: { stdout: pages(["one", "two"], ["three"]) } }], () => host().prs.reviewBodies(7));
    assert.deepEqual(result, ["one", "two", "three"]);
    assert.deepEqual(calls, [{ args, input: "" }]);
    assert.ok(calls[0]?.args.includes("--paginate"));
  });

  it("returns the comments from every page of the comments query", async () => {
    const node = (id: string) => ({ id, author: { __typename: "User", login: "a-person" }, body: id, createdAt: "2026-01-02T03:04:05Z", updatedAt: "2026-01-02T03:04:05Z", lastEditedAt: null, url: `https://github.com/owner/repo/pull/7#${id}` });
    const { result, calls } = await withStubGh([{ args: COMMENTS_ARGS, reply: { stdout: pages([node("c1"), node("c2")], [node("c3")]) } }], () => host().prs.comments(7));
    assert.deepEqual(
      result.map((comment) => comment.id),
      ["c1", "c2", "c3"],
    );
    assert.deepEqual(calls, [{ args: COMMENTS_ARGS, input: "" }]);
    assert.ok(calls[0]?.args.includes("--paginate"));
  });

  it("reads the decision from every page of the reviews and the events", async () => {
    const review = (at: string) => ({ user, state: "APPROVED", submitted_at: at });
    const event = (kind: string, at: string) => ({ event: kind, actor: user, created_at: at });
    const reviews: PlannedCall = { args: ["api", "repos/owner/repo/pulls/7/reviews", "--paginate", "--jq", ...JSON_LINES], reply: { stdout: pages([review("2026-01-02T00:00:00Z")], [review("2026-01-03T00:00:00Z")]) } };
    const events: PlannedCall = { args: ["api", "repos/owner/repo/issues/7/events", "--paginate", "--jq", ...JSON_LINES], reply: { stdout: pages([event("labeled", "2026-01-01T00:00:00Z")], [event("merged", "2026-01-05T00:00:00Z")]) } };
    const { result, calls } = await withStubGh([reviews, events], () => host().prs.decision(7));
    assert.deepEqual(
      result.approvals.map((approval) => approval.at),
      ["2026-01-02T00:00:00Z", "2026-01-03T00:00:00Z"],
    );
    assert.deepEqual(result.closedBy, { actor: { login: "a-person", person: true }, at: "2026-01-05T00:00:00Z" });
    assert.deepEqual(
      calls.map((call) => call.args),
      [reviews.args, events.args],
    );
    assert.ok(calls.every((call) => call.args.includes("--paginate")));
  });

  it("reads the edit history through the GraphQL query, from every page", async () => {
    const label = (actor: { __typename: string } | null, at: string) => ({ __typename: "LabeledEvent", createdAt: at, label: { name: LABELS.implement }, actor });
    const rename = { __typename: "RenamedTitleEvent", createdAt: "2026-01-04T00:00:00Z" };
    const stdout = pages(
      [{ lastEditedAt: "2026-01-03T00:00:00Z", nodes: [label({ __typename: "User" }, "2026-01-02T00:00:00Z"), rename] }],
      [{ lastEditedAt: "2026-01-03T00:00:00Z", nodes: [label({ __typename: "Bot" }, "2026-01-05T00:00:00Z"), label(null, "2026-01-06T00:00:00Z")] }],
    );
    const { result, calls } = await withStubGh([{ args: EDIT_HISTORY_ARGS, reply: { stdout } }], () => host().issues.editHistory(7));
    assert.deepEqual(result, {
      lastEditedAt: "2026-01-03T00:00:00Z",
      renamedAt: ["2026-01-04T00:00:00Z"],
      labelEvents: [
        { label: LABELS.implement, actorType: "User", at: "2026-01-02T00:00:00Z" },
        { label: LABELS.implement, actorType: "Bot", at: "2026-01-05T00:00:00Z" },
        { label: LABELS.implement, actorType: undefined, at: "2026-01-06T00:00:00Z" },
      ],
    });
    assert.deepEqual(calls, [{ args: EDIT_HISTORY_ARGS, input: "" }]);
    assert.ok(calls[0]?.args.includes("--paginate"));
  });

  it("reads the edit history of an issue that nobody edited", async () => {
    const stdout = pages([{ lastEditedAt: null, nodes: [] }]);
    const { result } = await withStubGh([{ args: EDIT_HISTORY_ARGS, reply: { stdout } }], () => host().issues.editHistory(7));
    assert.deepEqual(result, { lastEditedAt: undefined, renamedAt: [], labelEvents: [] });
  });

  it("fails the read of the edit history when a time is missing or isn't a time", async () => {
    const label = { __typename: "LabeledEvent", createdAt: "2026-01-02T00:00:00Z", label: { name: LABELS.implement }, actor: { __typename: "User" } };
    const broken = [
      { lastEditedAt: "soon", nodes: [label] },
      { lastEditedAt: 5, nodes: [label] },
      { nodes: [label] },
      { lastEditedAt: null, nodes: [{ ...label, createdAt: "soon" }] },
      { lastEditedAt: null, nodes: [label, { __typename: "RenamedTitleEvent", createdAt: "soon" }] },
    ];
    for (const page of broken) {
      await assert.rejects(withStubGh([{ args: EDIT_HISTORY_ARGS, reply: { stdout: pages([page]) } }], () => host().issues.editHistory(7)), /needs a time/, JSON.stringify(page));
    }
  });

  it("returns the label events from every page of the events", async () => {
    const event = (kind: string, label: string, at: string) => ({ event: kind, actor: user, created_at: at, label: { name: label } });
    const args = ["api", "repos/owner/repo/issues/7/events", "--paginate", "--jq", ...JSON_LINES];
    const stdout = pages([event("labeled", "one", "2026-01-02T00:00:00Z")], [event("unlabeled", "one", "2026-01-03T00:00:00Z"), event("labeled", "two", "2026-01-04T00:00:00Z")]);
    const { result, calls } = await withStubGh([{ args, reply: { stdout } }], () => host().prs.labelEvents(7));
    assert.deepEqual(
      result.map((entry) => `${entry.action} ${entry.label}`),
      ["added one", "removed one", "added two"],
    );
    assert.deepEqual(calls, [{ args, input: "" }]);
    assert.ok(calls[0]?.args.includes("--paginate"));
  });
});

describe("the real host's GitHub failures, against a stub gh (R-FACTORY-005)", () => {
  const ISSUE_FIELDS = "number,title,body,labels,issueType,createdAt,comments";
  const SUMMARY_FIELDS = "number,title,labels,issueType,createdAt";
  const JSON_LINES = [".[] | @json"];
  const path = "repos/owner/repo/issues/7";
  const NOT_FOUND = "gh: Not Found (HTTP 404)";
  const RATE_LIMIT = "gh: API rate limit exceeded for user ID 1. (HTTP 403)";

  describe("a missing issue", () => {
    const find: PlannedCall["args"] = ["api", path];

    it("reads a 404 as no issue", async () => {
      const { result } = await withStubGh([{ args: find, reply: { stdout: JSON.stringify({ message: "Not Found", status: "404" }), stderr: NOT_FOUND, exitCode: 1 } }], () => host().issues.find(7));
      assert.equal(result, undefined);
    });

    it("reads a 410 as no issue", async () => {
      const { result } = await withStubGh([{ args: find, reply: { stdout: JSON.stringify({ message: "This issue was deleted", status: "410" }), stderr: "gh: This issue was deleted (HTTP 410)", exitCode: 1 } }], () => host().issues.find(7));
      assert.equal(result, undefined);
    });

    it("reads a pull request as no issue", async () => {
      const pull = { id: 907, number: 7, title: "a pull request", state: "open", repository_url: "https://api.github.com/repos/owner/repo", pull_request: { url: "https://api.github.com/repos/owner/repo/pulls/7" } };
      const { result } = await withStubGh([{ args: find, reply: { stdout: JSON.stringify(pull) } }], () => host().issues.find(7));
      assert.equal(result, undefined);
    });

    it("throws from view on a 404, with the message of gh", async () => {
      const args = ["issue", "view", "7", "--json", ISSUE_FIELDS];
      await withStubGh([{ args, reply: { stderr: NOT_FOUND, exitCode: 1 } }], async () => {
        await assert.rejects(host().issues.view(7), /Not Found \(HTTP 404\)/);
      });
    });

    it("throws from parent on a 404, with the message of gh", async () => {
      await withStubGh([{ args: find, reply: { stderr: NOT_FOUND, exitCode: 1 } }], async () => {
        await assert.rejects(host().issues.parent(7), /Not Found \(HTTP 404\)/);
      });
    });
  });

  describe("a rate limit", () => {
    const failed = { stderr: RATE_LIMIT, exitCode: 1 };
    const reads: { name: string; args: string[]; read: (host: FactoryHost) => Promise<unknown> }[] = [
      { name: "issues.view", args: ["issue", "view", "7", "--json", ISSUE_FIELDS], read: (h) => h.issues.view(7) },
      { name: "issues.list", args: ["issue", "list", "--state", "open", "--label", LABELS.implement, "--limit", "200", "--json", ISSUE_FIELDS], read: (h) => h.issues.list(LABELS.implement) },
      { name: "issues.listRecentlyUpdated", args: ["issue", "list", "--state", "open", "--search", "sort:updated-desc", "--limit", "5", "--json", SUMMARY_FIELDS], read: (h) => h.issues.listRecentlyUpdated(5) },
      { name: "issues.blockedBy", args: ["api", path], read: (h) => h.issues.blockedBy(7) },
      { name: "issues.blocking", args: ["api", `${path}/dependencies/blocking`, "--paginate", "--jq", ...JSON_LINES], read: (h) => h.issues.blocking(7) },
      { name: "issues.parent", args: ["api", path], read: (h) => h.issues.parent(7) },
      { name: "issues.subIssues", args: ["api", `${path}/sub_issues`, "--paginate", "--jq", ...JSON_LINES], read: (h) => h.issues.subIssues(7) },
      { name: "prs.view", args: ["pr", "view", "7", "--json", "number,title,body,author,headRefName,headRefOid,baseRefName,labels,isDraft,headRepository,headRepositoryOwner,state,commits,files"], read: (h) => h.prs.view(7) },
      { name: "prs.diff", args: ["pr", "diff", "7"], read: (h) => h.prs.diff(7) },
      { name: "prs.reviewBodies", args: ["api", "repos/owner/repo/pulls/7/reviews", "--paginate", "--jq", ".[].body | @json"], read: (h) => h.prs.reviewBodies(7) },
      { name: "prs.reviews", args: ["api", "repos/owner/repo/pulls/7/reviews", "--paginate", "--jq", REVIEWS_JQ_ARG], read: (h) => h.prs.reviews(7) },
      { name: "prs.comments", args: COMMENTS_ARGS, read: (h) => h.prs.comments(7) },
      { name: "prs.times", args: ["pr", "view", "7", "--json", "closedAt,mergedAt,reviews"], read: (h) => h.prs.times(7) },
      { name: "prs.decision", args: ["api", "repos/owner/repo/pulls/7/reviews", "--paginate", "--jq", ...JSON_LINES], read: (h) => h.prs.decision(7) },
      { name: "prs.labelEvents", args: ["api", "repos/owner/repo/issues/7/events", "--paginate", "--jq", ...JSON_LINES], read: (h) => h.prs.labelEvents(7) },
      { name: "prs.requiredChecks", args: REQUIRED_CHECKS_ARGS, read: (h) => h.prs.requiredChecks(7) },
      { name: "prs.openForBranch", args: ["pr", "list", "--head", "agent/issue-3", "--state", "open", "--json", "number"], read: (h) => h.prs.openForBranch("agent/issue-3") },
    ];

    for (const { name, args, read } of reads) {
      it(`throws from ${name}, with the message of gh`, async () => {
        await withStubGh([{ args, reply: failed }], async () => {
          await assert.rejects(read(host()), /API rate limit exceeded/);
        });
      });
    }

    it("throws from issues.find, with the message that gh prints on standard output", async () => {
      const stdout = JSON.stringify({ message: "API rate limit exceeded for user ID 1.", status: "403" });
      await withStubGh([{ args: ["api", path], reply: { stdout, exitCode: 1 } }], async () => {
        await assert.rejects(host().issues.find(7), /API rate limit exceeded/);
      });
    });
  });
});

describe("the methods that swallow a failed call today, against a stub gh", () => {
  const RATE_LIMIT = "gh: API rate limit exceeded for user ID 1. (HTTP 403)";
  const failed = { stderr: RATE_LIMIT, exitCode: 1 };

  it("returns undefined from prs.postReview", async () => {
    const args = ["api", "--method", "POST", "repos/owner/repo/pulls/7/reviews", "--input", "-"];
    const review = { commitId: "abc123", body: "a summary", comments: [] };
    const { result } = await withStubGh([{ args, reply: failed }], () => host().prs.postReview(7, review));
    assert.equal(result, undefined);
  });

  it("returns an empty list from git.branchAuthorEmails", async () => {
    const args = ["api", "repos/owner/repo/compare/main...agent/issue-3", "--jq", "[.commits[].commit.author.email]"];
    const { result } = await withStubGh([{ args, reply: failed }], () => host().git.branchAuthorEmails("main", "agent/issue-3"));
    assert.deepEqual(result, []);
  });

  it("returns an empty list from prs.checks", async () => {
    const args = ["pr", "checks", "7", "--json", "name,workflow,bucket,link"];
    const { result } = await withStubGh([{ args, reply: failed }], () => host().prs.checks(7));
    assert.deepEqual(result, []);
  });
});

describe("the real host's malformed replies, against a stub gh", () => {
  const ISSUE_FIELDS = "number,title,body,labels,issueType,createdAt,comments";
  const NOT_JSON = "<html>Bad Gateway</html>";
  const PR_FIELDS = "number,title,body,author,headRefName,headRefOid,baseRefName,labels,isDraft,headRepository,headRepositoryOwner,state,commits,files";

  // Each read has one reply that isn't JSON and one that parses to a shape that the read rejects.
  const reads: { name: string; args: string[]; wrongShape: string; read: (host: FactoryHost) => Promise<unknown> }[] = [
    { name: "issues.view", args: ["issue", "view", "7", "--json", ISSUE_FIELDS], wrongShape: "[]", read: (h) => h.issues.view(7) },
    { name: "issues.list", args: ["issue", "list", "--state", "open", "--label", LABELS.implement, "--limit", "200", "--json", ISSUE_FIELDS], wrongShape: "[1]", read: (h) => h.issues.list(LABELS.implement) },
    { name: "prs.view", args: ["pr", "view", "7", "--json", PR_FIELDS], wrongShape: "[]", read: (h) => h.prs.view(7) },
    { name: "prs.comments", args: COMMENTS_ARGS, wrongShape: JSON.stringify({ message: "Bad credentials" }), read: (h) => h.prs.comments(7) },
    { name: "prs.requiredChecks", args: REQUIRED_CHECKS_ARGS, wrongShape: JSON.stringify({ errors: [{ message: "Bad credentials" }] }), read: (h) => h.prs.requiredChecks(7) },
  ];

  for (const { name, args, wrongShape, read } of reads) {
    it(`throws from ${name} for a reply that isn't JSON`, async () => {
      await withStubGh([{ args, reply: { stdout: NOT_JSON } }], async () => {
        await assert.rejects(read(host()), SyntaxError);
      });
    });

    it(`throws from ${name} for a reply with a shape that it rejects`, async () => {
      await withStubGh([{ args, reply: { stdout: wrongShape } }], async () => {
        await assert.rejects(read(host()), Error);
      });
    });
  }

  it("returns the pull request's URL from prs.postReview for a reply that isn't JSON", async () => {
    const args = ["api", "--method", "POST", "repos/owner/repo/pulls/7/reviews", "--input", "-"];
    const review = { commitId: "abc123", body: "a summary", comments: [] };
    const { result } = await withStubGh([{ args, reply: { stdout: NOT_JSON } }], () => host().prs.postReview(7, review));
    assert.equal(result, "https://github.com/owner/repo/pull/7");
  });
});

/** How the guard treats one host method: a stub-`gh` test covers it, or it's exempt for a stated reason. */
type Coverage = "covered" | { readonly exempt: string };

const GIT_TESTS = "It never calls `gh`. `shared/real-host-git.test.ts` tests it on a real repository.";
const AGENT_TESTS = "It never calls `gh`. The test of the run summary above tests it through a stub `runAgent`.";

/** Every method of the real host's `issues`, `prs`, `git`, `agent`, and `dispatch` members. */
const COVERAGE: Readonly<Record<string, Coverage>> = {
  "issues.view": "covered",
  "issues.list": "covered",
  "issues.listRecentlyUpdated": "covered",
  "issues.setBody": "covered",
  "issues.setTitle": "covered",
  "issues.setIssueType": "covered",
  "issues.create": "covered",
  "issues.comment": "covered",
  "issues.close": "covered",
  "issues.editLabels": "covered",
  "issues.find": "covered",
  "issues.editHistory": "covered",
  "issues.blockedBy": "covered",
  "issues.blocking": "covered",
  "issues.parent": "covered",
  "issues.subIssues": "covered",
  "issues.addBlockedBy": "covered",
  "issues.addSubIssue": "covered",
  "prs.view": "covered",
  "prs.diff": "covered",
  "prs.reviewBodies": "covered",
  "prs.reviews": "covered",
  "prs.checks": "covered",
  "prs.postReview": "covered",
  "prs.comments": "covered",
  "prs.times": "covered",
  "prs.decision": "covered",
  "prs.labelEvents": "covered",
  "prs.requiredChecks": "covered",
  "prs.editLabels": "covered",
  "prs.comment": "covered",
  "prs.commentHidden": "covered",
  "prs.openForBranch": "covered",
  "prs.create": "covered",
  "git.branchAuthorEmails": "covered",
  "git.changedPaths": { exempt: GIT_TESTS },
  "git.commitMessages": { exempt: GIT_TESTS },
  "git.mergeBase": { exempt: GIT_TESTS },
  "git.revision": { exempt: GIT_TESTS },
  "git.commitFiles": { exempt: GIT_TESTS },
  "git.squash": { exempt: GIT_TESTS },
  "git.push": { exempt: GIT_TESTS },
  "agent.runForText": { exempt: AGENT_TESTS },
  "agent.runForCommits": { exempt: AGENT_TESTS },
  "agent.runForObject": { exempt: AGENT_TESTS },
  dispatch: "covered",
};

/** The name of each method of the five members that the guard lists. */
function methodsOf(host: FactoryHost): string[] {
  const members = { issues: host.issues, prs: host.prs, git: host.git, agent: host.agent };
  return [...Object.entries(members).flatMap(([member, methods]) => Object.keys(methods).map((name) => `${member}.${name}`)), "dispatch"];
}

/** Throws a message that names each method with no listing, and each covered method that no test called through the stub `gh`. */
function assertGuarded(host: FactoryHost, coverage: Readonly<Record<string, Coverage>>, calledNames: ReadonlySet<string>): void {
  const unlisted = methodsOf(host).filter((name) => coverage[name] === undefined);
  const uncalled = Object.entries(coverage).filter(([name, entry]) => entry === "covered" && !calledNames.has(name));
  const problems = [
    ...unlisted.map((name) => `${name} is neither covered by a stub-gh test nor exempt`),
    ...uncalled.map(([name]) => `${name} is listed as covered, but no test called it through the stub gh`),
  ];
  if (problems.length > 0) throw new Error(problems.join("\n"));
}

// This block runs last in the file, so `called` holds the calls of every test above.
describe("the guard on the real host's methods", () => {
  const coveredNames = Object.entries(COVERAGE).flatMap(([name, entry]) => (entry === "covered" ? [name] : []));

  it("lists each method of the real host as covered by a stub-gh test or exempt, and every covered method was called through the stub gh", () => {
    assert.doesNotThrow(() => { assertGuarded(host(), COVERAGE, called); });
  });

  it("fails and names a method that has no listing", () => {
    const real = host();
    const withExtra = { ...real, issues: { ...real.issues, reopen: async () => {} } } as unknown as FactoryHost;
    assert.throws(() => { assertGuarded(withExtra, COVERAGE, new Set(coveredNames)); }, /issues\.reopen is neither covered/);
  });

  it("fails and names a method that is listed as covered but was never called through the stub gh", () => {
    const calledWithoutView = new Set(coveredNames.filter((name) => name !== "issues.view"));
    assert.throws(() => { assertGuarded(host(), COVERAGE, calledWithoutView); }, /issues\.view is listed as covered, but no test called it/);
  });
});
