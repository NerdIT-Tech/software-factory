// The real host's git calls, against a throwaway repository. The flow tests
// use the fake host, so this file checks that the real one keeps the same
// contract where git's defaults would break it.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { realHost } from "./real-host.ts";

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
