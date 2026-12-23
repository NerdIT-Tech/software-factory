// The real host's git calls, against a throwaway repository. The flow tests
// use the fake host, so this file checks that the real one keeps the same
// contract where git's defaults would break it.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { AgentRequest } from "./host.ts";
import type { RealHostOptions } from "./real-host.ts";
import { z } from "zod";
import { guardChanges } from "../implement/guard.ts";
import { agentArgs, agentConfig, blockersFrom, foundIssueFrom, labelEventsFrom, linkedIssueFrom, postedReviewUrlFrom, prCommentFrom, prDecisionFrom, prepareWorkspace, prTimesFrom, realHost, requiredChecksFrom, RUN_SUMMARY_FILE, runRecorded, writeRunSummary } from "./real-host.ts";
import { settingFor } from "./role.ts";

let dir = "";
const run = (...args: string[]): string => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
const write = (path: string, text: string): void => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

before(() => {
  dir = mkdtempSync(join(tmpdir(), "real-host-"));
  run("init", "-q", "-b", "main");
  run("config", "user.name", "test");
  run("config", "user.email", "test@example.invalid");
  write("pkg/a/VERSION", "1.0.0\nwith enough text that git sees a rename\n");
  write("pkg/a/main.txt", "v1\n");
  run("add", ".");
  run("commit", "-q", "-m", "base");
});

after(() => rmSync(dir, { recursive: true, force: true }));

const host = () => realHost({ repository: "owner/repo", appSlug: "factory-app", dispatchRef: "main", cwd: dir });

describe("the real host's git", () => {
  it("lists both sides of a rename as changed paths", async () => {
    run("checkout", "-q", "-b", "rename");
    run("mv", "pkg/a/VERSION", "pkg/a/version");
    run("commit", "-q", "-m", "rename");
    run("checkout", "-q", "main");
    assert.deepEqual((await host().git.changedPaths("main", "rename")).sort(), ["pkg/a/VERSION", "pkg/a/version"]);
  });

  it("reads non-ASCII paths unquoted, so the guard and the door rules match them", async () => {
    run("checkout", "-q", "-b", "non-ascii", "main");
    write(".github/workflows/é.yml", "name: x\n");
    write("docs/adrs/café.md", "text\n");
    run("add", ".");
    run("commit", "-q", "-m", "add non-ASCII paths");
    run("checkout", "-q", "main");
    const paths = await host().git.changedPaths("main", "non-ascii");
    assert.deepEqual([...paths].sort(), [".github/workflows/é.yml", "docs/adrs/café.md"]);
    const refused = guardChanges(paths, { neverEdit: [], humanReview: ["docs/adrs/**"] });
    assert.equal(refused.kind, "refuse");
    const allowed = guardChanges(["docs/adrs/café.md"], { neverEdit: [], humanReview: ["docs/adrs/**"] });
    assert.deepEqual(allowed, { kind: "allow", humanReview: true });
  });

  it("reads paths with a space, a double quote, or a newline unchanged", async () => {
    const names = ["pkg/with space.txt", 'pkg/with"quote.txt', "pkg/with\nnewline.txt"];
    run("checkout", "-q", "-b", "odd-names", "main");
    for (const name of names) write(name, "x\n");
    run("add", ".");
    run("commit", "-q", "-m", "add odd names");
    run("checkout", "-q", "main");
    assert.deepEqual((await host().git.changedPaths("main", "odd-names")).sort(), [...names].sort());
  });

  it("lists both sides of a non-ASCII rename as changed paths", async () => {
    run("checkout", "-q", "-b", "rename-non-ascii", "main");
    run("mv", "pkg/a/VERSION", "pkg/a/versión");
    run("commit", "-q", "-m", "rename");
    run("checkout", "-q", "main");
    assert.deepEqual((await host().git.changedPaths("main", "rename-non-ascii")).sort(), ["pkg/a/VERSION", "pkg/a/versión"]);
  });

  it("lists a directory entry with a non-ASCII name or a newline unchanged", async () => {
    run("checkout", "-q", "-b", "list-names", "main");
    write("names/café.md", "x\n");
    write("names/two\nlines.md", "x\n");
    run("add", ".");
    run("commit", "-q", "-m", "add names");
    run("checkout", "-q", "main");
    assert.deepEqual(await host().git.revision("list-names").list("names"), ["café.md", "two\nlines.md"]);
  });

  it("commits files onto a branch without touching the working tree", async () => {
    run("branch", "scaffold", "main");
    await host().git.commitFiles("scaffold", "chore(a): add files", { "pkg/b/VERSION": "0.1.0\n", "pkg/a/main.txt": "v2\n" });
    assert.equal(run("show", "scaffold:pkg/b/VERSION"), "0.1.0");
    assert.equal(run("show", "scaffold:pkg/a/main.txt"), "v2");
    assert.equal(run("show", "scaffold:pkg/a/VERSION").startsWith("1.0.0"), true);
    assert.equal(run("log", "-1", "--format=%an %s", "scaffold"), "software-factory chore(a): add files");
    assert.equal(run("status", "--porcelain"), "");
  });

  it("squashes a branch's new commits into one, with the same tree", async () => {
    run("checkout", "-q", "-b", "squash", "main");
    for (const name of ["one", "two"]) {
      write(`pkg/a/${name}.txt`, `${name}\n`);
      run("add", ".");
      run("commit", "-q", "-m", `docs: add ${name}`);
    }
    const tree = run("rev-parse", "squash^{tree}");
    run("checkout", "-q", "main");
    await host().git.squash("main", "squash", "docs: add both\n\nAddress-Round: 1\n");
    assert.equal(run("rev-list", "--count", "main..squash"), "1");
    assert.equal(run("rev-parse", "squash^{tree}"), tree);
    assert.equal(run("log", "-1", "--format=%B", "squash"), "docs: add both\n\nAddress-Round: 1");
  });
});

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
    assert.deepEqual(JSON.parse(readFileSync(join(runDir, RUN_SUMMARY_FILE), "utf8")), {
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
    const summary = JSON.parse(readFileSync(join(runDir, RUN_SUMMARY_FILE), "utf8"));
    assert.equal(summary.transcript, "read");
    assert.deepEqual(summary.invoked, ["upstream:tdd"]);
  });

  it("never reads outside the projects folder for a session ID that isn't an ID", () => {
    const runDir = join(dir, "summary-bad-id");
    const projects = join(dir, "claude-projects-2");
    mkdirSync(join(projects, "p"), { recursive: true });
    writeFileSync(join(dir, "outside.jsonl"), `${line}\n`);
    writeRunSummary({ ...base, workspace: { dir: runDir, inputs: {}, skills: ["upstream:tdd"] } }, { iterations: [{ sessionId: "../../outside" }] }, projects);
    assert.equal(JSON.parse(readFileSync(join(runDir, RUN_SUMMARY_FILE), "utf8")).transcript, "missing");
  });

  it("says so when the transcript is missing, and still writes the summary", () => {
    const runDir = join(dir, "summary-missing");
    writeRunSummary({ ...base, workspace: { dir: runDir, inputs: {}, skills: [] } }, { iterations: [{ sessionFilePath: join(dir, "nowhere.jsonl") }] });
    const summary = JSON.parse(readFileSync(join(runDir, RUN_SUMMARY_FILE), "utf8"));
    assert.equal(summary.transcript, "missing");
    assert.equal(summary.signal, null);
  });

  it("records a run that the runner stops, and still passes on its error", async () => {
    const runDir = join(dir, "summary-thrown");
    const request: AgentRequest = { ...base, workspace: { dir: runDir, inputs: {}, skills: ["upstream:tdd"] } };
    await assert.rejects(runRecorded(request, async () => { throw new Error("idle timeout"); }), /idle timeout/);
    const summary = JSON.parse(readFileSync(join(runDir, RUN_SUMMARY_FILE), "utf8"));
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
    const summary = JSON.parse(readFileSync(join(runDir, RUN_SUMMARY_FILE), "utf8"));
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
      await start({ ...base, workspace: { dir: runDir, inputs: {}, skills: [] } });
      const summary = JSON.parse(readFileSync(join(runDir, RUN_SUMMARY_FILE), "utf8"));
      assert.equal(summary.finished, true, method);
      assert.deepEqual(summary.tools, { Skill: 1 }, method);
    }
  });

  it("writes nothing for a run without a workspace", () => {
    assert.doesNotThrow(() => writeRunSummary(base, { iterations: [] }));
  });
});

describe("the real host's Issue type write (R-FACTORY-004)", () => {
  it("sends a PATCH with the type to the issue's REST path", async () => {
    // A stand-in `gh` on the PATH records its arguments and its standard input.
    const bin = mkdtempSync(join(tmpdir(), "fake-gh-"));
    const record = join(bin, "record.txt");
    writeFileSync(join(bin, "gh"), `#!/bin/sh\nprintf '%s\\n' "$@" > '${record}'\ncat >> '${record}'\n`);
    chmodSync(join(bin, "gh"), 0o755);
    const path = process.env["PATH"];
    process.env["PATH"] = `${bin}:${path ?? ""}`;
    try {
      await host().issues.setIssueType(7, "Bug");
    } finally {
      if (path === undefined) delete process.env["PATH"];
      else process.env["PATH"] = path;
    }
    const recorded = readFileSync(record, "utf8");
    rmSync(bin, { recursive: true, force: true });
    assert.equal(recorded, 'api\n--method\nPATCH\nrepos/owner/repo/issues/7\n--input\n-\n{"type":"Bug"}');
  });
});
