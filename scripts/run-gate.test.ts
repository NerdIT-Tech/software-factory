// Tests the run-gate command as a process in temporary Git repositories. Stub
// npm scripts stand in for the real gates and leave a trace when they run, so
// no test runs Stryker or uses the network.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const BASE = join(dirname(fileURLToPath(import.meta.url)), "..");
const GATES = ["mutation", "pins"] as const;
const POLICY_MODULE = "policy/decide é.ts";
const MARKETPLACE = ".claude-plugin/marketplace.json";

let repository: string;

function git(...args: string[]): string {
  return execFileSync("git", ["-C", repository, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  }).trim();
}

function write(path: string, text: string): void {
  mkdirSync(dirname(join(repository, path)), { recursive: true });
  writeFileSync(join(repository, path), text);
}

function commitAll(): void {
  git("add", "-A");
  git("commit", "--quiet", "-m", "x");
}

/** Makes a pull request's change on a branch, and checks out its merge commit, as GitHub Actions does. */
function mergePullRequest(change: () => void): void {
  git("switch", "--quiet", "-c", "feature");
  change();
  commitAll();
  git("switch", "--quiet", "main");
  // A commit that reached main after the branch started isn't part of the pull request.
  write("on-main.md", "main\n");
  commitAll();
  git("merge", "--quiet", "--no-ff", "-m", "merge", "feature");
}

/** Runs the command for `gate` as a step of a workflow that `event` started. */
function runGate(gate: string, event: string | undefined) {
  const env = { ...process.env };
  delete env["GITHUB_EVENT_NAME"];
  if (event !== undefined) env["GITHUB_EVENT_NAME"] = event;
  const { status, stdout, stderr } = spawnSync(join(BASE, "node_modules", ".bin", "tsx"), [join(BASE, "scripts", "run-gate.ts"), gate], { cwd: repository, encoding: "utf8", env });
  return { status, output: stdout + stderr, ran: GATES.filter((name) => existsSync(join(repository, `ran-${name}`))) };
}

beforeEach(() => {
  repository = mkdtempSync(join(tmpdir(), "run-gate-"));
  git("init", "--quiet", "--initial-branch", "main");
  const stub = (name: string): string => `node -e "require('node:fs').writeFileSync('ran-${name}', '')"`;
  write("package.json", JSON.stringify({ private: true, scripts: { mutation: stub("mutation"), pins: stub("pins") } }));
  write("policy-modules.json", JSON.stringify([POLICY_MODULE]));
  write("stryker.config.mjs", "export default {};\n");
  write(POLICY_MODULE, "export const decide = () => true;\n");
  write(MARKETPLACE, "{}\n");
  write("README.md", "# Fixture\n");
  commitAll();
});

afterEach(() => {
  rmSync(repository, { recursive: true, force: true });
});

describe("the run-gate command on a pull request", () => {
  const triggers: { title: string; gate: string; path: string }[] = [
    { title: "a policy module", gate: "mutation", path: POLICY_MODULE },
    { title: "only the policy module list", gate: "mutation", path: "policy-modules.json" },
    { title: "only the Stryker configuration", gate: "mutation", path: "stryker.config.mjs" },
    { title: "the marketplace file", gate: "pins", path: MARKETPLACE },
  ];
  for (const { title, gate, path } of triggers) {
    it(`runs the ${gate} gate when the pull request changes ${title}, and names the file`, () => {
      // The trailing space keeps the policy module list valid.
      mergePullRequest(() => { write(path, path === "policy-modules.json" ? `${JSON.stringify([POLICY_MODULE])} ` : "changed\n"); });
      const { status, output, ran } = runGate(gate, "pull_request");
      assert.equal(status, 0, output);
      assert.deepEqual(ran, [gate]);
      assert.ok(output.includes(path), output);
      assert.ok(!output.includes("on-main.md"), output);
    });
  }

  it("runs the mutation gate when the pull request deletes a policy module", () => {
    mergePullRequest(() => { rmSync(join(repository, POLICY_MODULE)); });
    assert.deepEqual(runGate("mutation", "pull_request").ran, ["mutation"]);
  });

  it("runs the mutation gate when the pull request renames a policy module", () => {
    mergePullRequest(() => { renameSync(join(repository, POLICY_MODULE), join(repository, "renamed.ts")); });
    assert.deepEqual(runGate("mutation", "pull_request").ran, ["mutation"]);
  });

  for (const gate of GATES) {
    it(`skips the ${gate} gate when the pull request changes only other files, and says why`, () => {
      mergePullRequest(() => { write("README.md", "# Changed\n"); });
      const { status, output, ran } = runGate(gate, "pull_request");
      assert.equal(status, 0, output);
      assert.deepEqual(ran, []);
      assert.match(output, new RegExp(`Skipped the ${gate} gate.*changes no file`));
    });
  }

  it("skips the mutation gate when the pull request changes only the marketplace file", () => {
    mergePullRequest(() => { write(MARKETPLACE, "changed\n"); });
    const { status, output, ran } = runGate("mutation", "pull_request");
    assert.equal(status, 0, output);
    assert.deepEqual(ran, []);
  });

  it("fails when the commit has no parent to compare with", () => {
    const { status, output, ran } = runGate("mutation", "pull_request");
    assert.notEqual(status, 0, output);
    assert.deepEqual(ran, []);
    assert.match(output, /can't list the changed files/);
  });

  it("fails when the commit isn't a merge commit, because its first parent isn't the base branch", () => {
    write("README.md", "# Changed\n");
    commitAll();
    const { status, output, ran } = runGate("mutation", "pull_request");
    assert.notEqual(status, 0, output);
    assert.deepEqual(ran, []);
    assert.match(output, /can't list the changed files/);
  });
});

describe("the run-gate command outside a pull request", () => {
  for (const gate of GATES) {
    for (const event of ["push", undefined]) {
      it(`runs the ${gate} gate on ${event ?? "a local run"}, whatever changed`, () => {
        const { status, output, ran } = runGate(gate, event);
        assert.equal(status, 0, output);
        assert.deepEqual(ran, [gate]);
      });
    }
  }

  it("exits with the gate's own status when the gate fails", () => {
    write("package.json", JSON.stringify({ private: true, scripts: { mutation: "exit 3" } }));
    assert.equal(runGate("mutation", "push").status, 3);
  });

  it("fails on an unknown gate name, and lists the gates", () => {
    // `constructor` is a name that every object has.
    for (const gate of ["mutations", "constructor"]) {
      const { status, output, ran } = runGate(gate, "push");
      assert.notEqual(status, 0, output);
      assert.deepEqual(ran, []);
      assert.match(output, /unknown gate.*mutation, pins/i);
    }
  });
});
