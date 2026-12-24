import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { type StubReply, withStubGh } from "../shared/stub-gh.ts";
import { fixtureConfig } from "../test/fixture-config.ts";
import { missingIssueTypes } from "./issue-types.ts";

describe("missingIssueTypes", () => {
  it("names each Issue type in the config that the repository lacks, once, in config order", () => {
    assert.deepEqual(missingIssueTypes(fixtureConfig, ["Task", "Feature"]), ["Bug", "Docs"]);
  });

  it("finds nothing missing when the repository has every Issue type", () => {
    assert.deepEqual(missingIssueTypes(fixtureConfig, ["Bug", "Docs", "Task"]), []);
  });

  it("matches names exactly, so a misspelled rule shows up", () => {
    assert.deepEqual(missingIssueTypes(fixtureConfig, ["bug", "Docs"]), ["Bug"]);
  });
});

describe("the Issue type check, run as a command", () => {
  const root = join(import.meta.dirname, "..");
  const tsx = join(root, "node_modules", ".bin", "tsx");
  const command = join(root, "setup", "issue-types.ts");
  const fixtureUrl = pathToFileURL(join(root, "test", "fixture-config.ts")).href;

  /** The only `gh` call that the check makes when `GH_REPO` is set. It's a GraphQL query, so it only reads. */
  const READ_ISSUE_TYPES = [
    "api",
    "graphql",
    "-f",
    "query=query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { issueTypes(first: 100) { nodes { name } } } }",
    "-f",
    "owner=owner",
    "-f",
    "name=name",
    "--jq",
    ".data.repository.issueTypes",
  ];

  let cwd: string;
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "issue-types-"));
    mkdirSync(join(cwd, ".factory"));
    writeFileSync(join(cwd, ".factory", "config.ts"), `export { fixtureConfig as config } from ${JSON.stringify(fixtureUrl)};\n`);
  });
  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  /** Runs the check the way setup/wizard.sh does, with `reply` as GitHub's answer. */
  const check = (reply: StubReply) =>
    withStubGh([{ args: READ_ISSUE_TYPES, reply }], async () => {
      const { status, stdout, stderr } = spawnSync(tsx, [command], {
        cwd,
        encoding: "utf8",
        // Node passes NODE_V8_COVERAGE to a child process even when `env` leaves
        // it out. An empty value keeps this process out of the coverage report.
        env: { ...process.env, GH_REPO: "owner/name", NODE_V8_COVERAGE: "" },
      });
      return { status, stdout, stderr };
    });

  const issueTypes = (...names: string[]): StubReply => ({ stdout: JSON.stringify({ nodes: names.map((name) => ({ name })) }) });

  it("names each missing Issue type on standard error, creates none, and exits with 2", async () => {
    const { result, calls } = await check(issueTypes("Task"));
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /owner\/name lacks: Bug, Docs\./);
    assert.equal(result.stdout, "");
    assert.deepEqual(calls, [{ args: READ_ISSUE_TYPES, input: "" }]);
  });

  it("says that every Issue type exists and exits with 0", async () => {
    const { result, calls } = await check(issueTypes("Task", "Bug", "Docs"));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^Every Issue type .* exists\.$/m);
    assert.equal(result.stderr, "");
    assert.deepEqual(calls, [{ args: READ_ISSUE_TYPES, input: "" }]);
  });

  it("reports a failed gh call, exits with neither 0 nor 2, and names no Issue type as missing", async () => {
    const { result, calls } = await check({ stderr: "gh: HTTP 502", exitCode: 1 });
    // A signal gives a null status, which is neither 0 nor 2 but isn't an exit code.
    assert.equal(typeof result.status, "number");
    assert.notEqual(result.status, 0);
    assert.notEqual(result.status, 2);
    assert.match(result.stderr, /gh: HTTP 502/);
    assert.doesNotMatch(result.stdout + result.stderr, /\b(?:lacks|Bug|Docs)\b/);
    assert.deepEqual(calls, [{ args: READ_ISSUE_TYPES, input: "" }]);
  });
});
