// The real host's git operations, against real temporary repositories. The flow
// tests use the fake host, so this file shows what `push`, `squash`,
// `commitFiles`, and `changedPaths` do to a real repository. A bare repository
// on disk serves as the remote for `push`.
//
// Every test runs with git's global and system configuration replaced by a
// controlled one that holds a decoy identity. A test result then doesn't depend
// on the configuration of the machine that runs it.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import { guardChanges } from "../implement/guard.ts";
import { fixtureConfig } from "../test/fixture-config.ts";
import { AGENT_EMAIL, AGENT_NAME } from "./identity.ts";
import { realHost } from "./real-host.ts";

const DECOY = { name: "decoy-person", email: "decoy@example.invalid", branch: "decoy-branch" };
const ISOLATED = ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_NOSYSTEM", "HOME", "XDG_CONFIG_HOME"] as const;

/**
 * Replaces git's global and system configuration for the whole run. The host's
 * `exec` passes `process.env` to `git`, so the replacement reaches its calls.
 * Returns a function that restores the old values.
 */
function isolateGit(): () => void {
  const root = mkdtempSync(join(tmpdir(), "git-isolation-"));
  const saved = ISOLATED.map((name) => [name, process.env[name]] as const);
  const global = join(root, "global.gitconfig");
  const system = join(root, "system.gitconfig");
  writeFileSync(global, `[user]\n\tname = ${DECOY.name}\n\temail = ${DECOY.email}\n[init]\n\tdefaultBranch = ${DECOY.branch}\n`);
  writeFileSync(system, "");
  process.env["GIT_CONFIG_GLOBAL"] = global;
  process.env["GIT_CONFIG_SYSTEM"] = system;
  process.env["GIT_CONFIG_NOSYSTEM"] = "1";
  process.env["HOME"] = join(root, "home");
  process.env["XDG_CONFIG_HOME"] = join(root, "xdg");
  return () => {
    for (const [name, value] of saved) {
      // The lint rejects `delete` with a computed key.
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
    rmSync(root, { recursive: true, force: true });
  };
}

let restoreGit: (() => void) | undefined;
let temporary: string[] = [];

before(() => {
  restoreGit = isolateGit();
});

after(() => {
  restoreGit?.();
});

afterEach(() => {
  for (const path of temporary) rmSync(path, { recursive: true, force: true });
  temporary = [];
});

const gitIn = (dir: string, ...args: string[]): string => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();

/** A repository on `main` with one commit, and the tools to read and change it with plain git. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "real-host-git-"));
  temporary.push(dir);
  const run = (...args: string[]): string => gitIn(dir, ...args);
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const commit = (message: string): string => {
    run("add", "-A");
    run("commit", "-q", "-m", message);
    return run("rev-parse", "HEAD");
  };
  run("init", "-q", "-b", "main");
  run("config", "user.name", "test");
  run("config", "user.email", "test@example.invalid");
  write("pkg/a/VERSION", "1.0.0\nwith enough text that git sees a rename\n");
  write("pkg/a/main.txt", "v1\n");
  commit("base");
  const host = (pushToken?: string) => realHost({ repository: "owner/repo", appSlug: "factory-app", dispatchRef: "main", cwd: dir, ...(pushToken === undefined ? {} : { pushToken }) });
  return { dir, run, write, commit, host };
}

/** A fixture with a bare repository as its `origin`. */
function fixtureWithRemote() {
  const local = fixture();
  const remote = mkdtempSync(join(tmpdir(), "real-host-remote-"));
  temporary.push(remote);
  gitIn(remote, "init", "-q", "--bare", "-b", "main");
  local.run("remote", "add", "origin", remote);
  return { ...local, remote, remoteRef: (branch: string): string => gitIn(remote, "rev-parse", "--verify", "-q", `refs/heads/${branch}`) };
}

describe("the git isolation", () => {
  it("replaces the global and system configuration with a controlled one that holds a decoy", () => {
    const { run } = fixture();
    assert.equal(run("config", "--global", "user.name"), DECOY.name);
    assert.equal(run("config", "--global", "init.defaultBranch"), DECOY.branch);
    assert.equal(process.env["GIT_CONFIG_SYSTEM"] !== undefined && readFileSync(process.env["GIT_CONFIG_SYSTEM"], "utf8"), "");
    for (const name of ["HOME", "XDG_CONFIG_HOME"] as const) assert.match(process.env[name] ?? "", /git-isolation-/);
  });
});

describe("the real host's git", () => {
  it("lists both sides of a rename as changed paths", async () => {
    const { run, host } = fixture();
    run("checkout", "-q", "-b", "rename");
    run("mv", "pkg/a/VERSION", "pkg/a/version");
    run("commit", "-q", "-m", "rename");
    run("checkout", "-q", "main");
    assert.deepEqual((await host().git.changedPaths("main", "rename")).sort(), ["pkg/a/VERSION", "pkg/a/version"]);
  });

  it("reads non-ASCII paths unquoted, so the guard and the door rules match them", async () => {
    const { run, write, commit, host } = fixture();
    run("checkout", "-q", "-b", "non-ascii", "main");
    write(".github/workflows/é.yml", "name: x\n");
    write("docs/adrs/café.md", "text\n");
    commit("add non-ASCII paths");
    run("checkout", "-q", "main");
    const paths = await host().git.changedPaths("main", "non-ascii");
    assert.deepEqual([...paths].sort(), [".github/workflows/é.yml", "docs/adrs/café.md"]);
    const refused = guardChanges(paths, { neverEdit: [], humanReview: ["docs/adrs/**"] });
    assert.equal(refused.kind, "refuse");
    const allowed = guardChanges(["docs/adrs/café.md"], { neverEdit: [], humanReview: ["docs/adrs/**"] });
    assert.deepEqual(allowed, { kind: "allow", humanReview: true });
  });

  it("reads paths with a space, a double quote, or a newline unchanged", async () => {
    const { run, write, commit, host } = fixture();
    const names = ["pkg/with space.txt", 'pkg/with"quote.txt', "pkg/with\nnewline.txt"];
    run("checkout", "-q", "-b", "odd-names", "main");
    for (const name of names) write(name, "x\n");
    commit("add odd names");
    run("checkout", "-q", "main");
    assert.deepEqual((await host().git.changedPaths("main", "odd-names")).sort(), [...names].sort());
  });

  it("lists both sides of a non-ASCII rename as changed paths", async () => {
    const { run, host } = fixture();
    run("checkout", "-q", "-b", "rename-non-ascii", "main");
    run("mv", "pkg/a/VERSION", "pkg/a/versión");
    run("commit", "-q", "-m", "rename");
    run("checkout", "-q", "main");
    assert.deepEqual((await host().git.changedPaths("main", "rename-non-ascii")).sort(), ["pkg/a/VERSION", "pkg/a/versión"]);
  });

  it("lists a directory entry with a non-ASCII name or a newline unchanged", async () => {
    const { run, write, commit, host } = fixture();
    run("checkout", "-q", "-b", "list-names", "main");
    write("names/café.md", "x\n");
    write("names/two\nlines.md", "x\n");
    commit("add names");
    run("checkout", "-q", "main");
    assert.deepEqual(await host().git.revision("list-names").list("names"), ["café.md", "two\nlines.md"]);
  });

  it("commits files onto a branch without touching the working tree", async () => {
    const { run, host } = fixture();
    run("branch", "scaffold", "main");
    await host().git.commitFiles("scaffold", "chore(a): add files", { "pkg/b/VERSION": "0.1.0\n", "pkg/a/main.txt": "v2\n" });
    assert.equal(run("show", "scaffold:pkg/b/VERSION"), "0.1.0");
    assert.equal(run("show", "scaffold:pkg/a/main.txt"), "v2");
    assert.equal(run("show", "scaffold:pkg/a/VERSION").startsWith("1.0.0"), true);
    assert.equal(run("log", "-1", "--format=%an %s", "scaffold"), "software-factory chore(a): add files");
    assert.equal(run("status", "--porcelain"), "");
  });

  it("squashes a branch's new commits into one, with the same tree", async () => {
    const { run, write, commit, host } = fixture();
    run("checkout", "-q", "-b", "squash", "main");
    for (const name of ["one", "two"]) {
      write(`pkg/a/${name}.txt`, `${name}\n`);
      commit(`docs: add ${name}`);
    }
    const tree = run("rev-parse", "squash^{tree}");
    run("checkout", "-q", "main");
    await host().git.squash("main", "squash", "docs: add both\n\nAddress-Round: 1\n");
    assert.equal(run("rev-list", "--count", "main..squash"), "1");
    assert.equal(run("rev-parse", "squash^"), run("rev-parse", "main"));
    assert.equal(run("rev-parse", "squash^{tree}"), tree);
    assert.equal(run("log", "-1", "--format=%B", "squash"), "docs: add both\n\nAddress-Round: 1");
  });
});

describe("the real host's push", () => {
  it("creates the remote branch, and then moves it forward", async () => {
    const { run, write, commit, host, remoteRef } = fixtureWithRemote();
    run("checkout", "-q", "-b", "feature");
    write("pkg/a/one.txt", "one\n");
    const first = commit("feat: add one");
    await host("dummy-token").git.push("feature", "feature");
    assert.equal(remoteRef("feature"), first);

    write("pkg/a/two.txt", "two\n");
    const second = commit("feat: add two");
    await host("dummy-token").git.push("feature", "feature");
    assert.equal(remoteRef("feature"), second);
  });

  it("throws on a non-fast-forward update, and leaves the remote branch unchanged", async () => {
    const { run, write, commit, host, remoteRef } = fixtureWithRemote();
    write("pkg/a/tip.txt", "tip\n");
    const tip = commit("feat: add tip");
    await host("dummy-token").git.push("main", "feature");
    assert.equal(remoteRef("feature"), tip);

    // The branch forks before the remote tip, so its history doesn't contain that tip.
    run("checkout", "-q", "-b", "diverged", "main~1");
    write("pkg/a/other.txt", "other\n");
    commit("feat: add other");
    await assert.rejects(host("dummy-token").git.push("diverged", "feature"));
    assert.equal(remoteRef("feature"), tip);
  });
});

describe("the real host's squash", () => {
  it("writes the factory identity, and leaves the working tree and index alone", async () => {
    const { run, write, commit, host } = fixture();
    run("checkout", "-q", "-b", "address", "main");
    write("pkg/a/one.txt", "one\n");
    commit("fix: add one");
    write("pkg/a/two.txt", "two\n");
    commit("fix: add two");
    run("checkout", "-q", "main");
    const index = run("ls-files", "-s");
    const head = run("rev-parse", "HEAD");
    await host().git.squash("main", "address", "fix: add both\n\nAddress-Round: 1\n");
    assert.equal(run("log", "-1", "--format=%an <%ae> %cn <%ce>", "address"), `${AGENT_NAME} <${AGENT_EMAIL}> ${AGENT_NAME} <${AGENT_EMAIL}>`);
    assert.equal(run("status", "--porcelain"), "");
    assert.equal(run("ls-files", "-s"), index);
    assert.equal(run("rev-parse", "HEAD"), head);
  });
});

describe("the real host's commitFiles", () => {
  it("adds a new file and a changed file to the branch with the factory identity", async () => {
    const { run, host } = fixture();
    run("branch", "scaffold", "main");
    await host().git.commitFiles("scaffold", "chore(a): add files", { "pkg/b/new.txt": "new\n", "pkg/a/main.txt": "v2\n" });
    assert.equal(run("show", "scaffold:pkg/b/new.txt"), "new");
    assert.equal(run("show", "scaffold:pkg/a/main.txt"), "v2");
    assert.equal(run("rev-list", "--count", "main..scaffold"), "1");
    assert.equal(run("log", "-1", "--format=%an <%ae> %cn <%ce>", "scaffold"), `${AGENT_NAME} <${AGENT_EMAIL}> ${AGENT_NAME} <${AGENT_EMAIL}>`);
  });

  it("leaves the working tree and the index unchanged", async () => {
    const { dir, run, host } = fixture();
    run("branch", "scaffold", "main");
    const index = run("ls-files", "-s");
    const head = run("rev-parse", "HEAD");
    await host().git.commitFiles("scaffold", "chore(a): add files", { "pkg/b/new.txt": "new\n", "pkg/a/main.txt": "v2\n" });
    assert.equal(run("status", "--porcelain"), "");
    assert.equal(run("ls-files", "-s"), index);
    assert.equal(run("rev-parse", "HEAD"), head);
    assert.equal(readFileSync(join(dir, "pkg/a/main.txt"), "utf8"), "v1\n");
    assert.throws(() => readFileSync(join(dir, "pkg/b/new.txt")));
  });
});

describe("the real host's changedPaths", () => {
  it("lists an added, a modified, a deleted, and a renamed file, with both sides of the rename", async () => {
    const { run, write, commit, host } = fixture();
    write("pkg/a/gone.txt", "gone\n");
    commit("chore: add a file to delete");
    run("checkout", "-q", "-b", "change");
    write("pkg/a/added.txt", "added\n");
    write("pkg/a/main.txt", "v2\n");
    run("rm", "-q", "pkg/a/gone.txt");
    run("mv", "pkg/a/VERSION", "pkg/a/version");
    commit("feat: change files");
    run("checkout", "-q", "main");
    assert.deepEqual((await host().git.changedPaths("main", "change")).sort(), ["pkg/a/VERSION", "pkg/a/added.txt", "pkg/a/gone.txt", "pkg/a/main.txt", "pkg/a/version"]);
  });

  it("doesn't list a change that landed on the base after the fork", async () => {
    const { run, write, commit, host } = fixture();
    run("checkout", "-q", "-b", "change");
    write("pkg/a/branch.txt", "branch\n");
    commit("feat: add on the branch");
    run("checkout", "-q", "main");
    write("pkg/a/later.txt", "later\n");
    commit("feat: add on the base");
    assert.deepEqual(await host().git.changedPaths("main", "change"), ["pkg/a/branch.txt"]);
  });
});

describe("the guard, on the paths that the real host reads", () => {
  const NEVER_EDIT = "pkg/a/VERSION";
  const HUMAN_REVIEW = "config/settings.txt";
  const OPEN = "pkg/a/moved.txt";

  /** Commits one change with plain git on a branch, and returns what the guard decides about it. */
  async function guardAfter(...change: readonly string[]) {
    const { run, write, commit, host } = fixture();
    write(HUMAN_REVIEW, "settings with enough text that git sees a rename\n");
    commit("chore: add settings");
    run("checkout", "-q", "-b", "change");
    run(...change);
    commit("feat: change a file");
    run("checkout", "-q", "main");
    return guardChanges(await host().git.changedPaths("main", "change"), fixtureConfig.tiers);
  }

  it("allows a change to the open path that each rename targets, without a person's review", () => {
    assert.deepEqual(guardChanges([OPEN], fixtureConfig.tiers), { kind: "allow", humanReview: false });
  });

  const refused = {
    kind: "refuse",
    reason: `the run changed never-edit paths, which agents never change: ${NEVER_EDIT}`,
  };
  const needsReview = { kind: "allow", humanReview: true };

  for (const [name, change, decision] of [
    ["refuses a rename of a never-edit file", ["mv", NEVER_EDIT, OPEN], refused],
    ["refuses a delete of a never-edit file", ["rm", "-q", NEVER_EDIT], refused],
    ["needs a person's review for a rename of a human-review file", ["mv", HUMAN_REVIEW, OPEN], needsReview],
    ["needs a person's review for a delete of a human-review file", ["rm", "-q", HUMAN_REVIEW], needsReview],
  ] as const) {
    it(name, async () => {
      assert.deepEqual(await guardAfter(...change), decision);
    });
  }
});
