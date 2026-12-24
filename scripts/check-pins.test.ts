// Tests the check-pins command against local git repositories, so no test calls the network (R-FACTORY-006).

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fetchPinned, hashSkillFolder, type FetchPinned, type Marketplace } from "../shared/skills.ts";
import { checkPins } from "./check-pins.ts";

const BASE = join(dirname(fileURLToPath(import.meta.url)), "..");
const ZEROS = "0".repeat(40);

let root: string;

function git(directory: string, ...args: string[]): string {
  return execFileSync("git", ["-C", directory, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  }).trim();
}

/** Writes each Skill folder in a new local repository, commits it, and returns the repository and its commit. */
function repository(name: string, skills: Record<string, string>): { url: string; path: string; sha: string } {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  git(path, "init", "--quiet");
  git(path, "config", "uploadpack.allowAnySHA1InWant", "true");
  return { ...commit(path, skills), path, url: pathToFileURL(path).href };
}

function commit(path: string, skills: Record<string, string>): { sha: string } {
  for (const [skill, text] of Object.entries(skills)) {
    mkdirSync(join(path, "skills", skill), { recursive: true });
    writeFileSync(join(path, "skills", skill, "SKILL.md"), text);
  }
  git(path, "add", "-A");
  git(path, "commit", "--quiet", "-m", "x");
  return { sha: git(path, "rev-parse", "HEAD") };
}

function marketplace(plugins: { name: string; url: string; sha: string; hashes?: Record<string, string> }[]): Marketplace {
  return {
    name: "factory",
    plugins: [
      { name: "base", source: "./" },
      ...plugins.map(({ name, url, sha, hashes }) => ({ name, source: { source: "url" as const, url, sha }, ...(hashes === undefined ? {} : { contentHashes: hashes }) })),
    ],
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "check-pins-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("checkPins", () => {
  it("passes when each granted Skill's hash matches the stored one", async () => {
    const upstream = repository("upstream", { tdd: "# tdd\n" });
    const hash = hashSkillFolder(join(upstream.path, "skills", "tdd"));
    assert.deepEqual(await checkPins({ marketplace: marketplace([{ name: "up", ...upstream, hashes: { tdd: hash } }]), granted: ["up:tdd", "base:writing-standard"] }), []);
  });

  it("fails a commit that doesn't exist, and names the plugin", async () => {
    const upstream = repository("upstream", { tdd: "# tdd\n" });
    const failures = await checkPins({ marketplace: marketplace([{ name: "up", url: upstream.url, sha: ZEROS }]), granted: ["up:tdd"] });
    assert.equal(failures.length, 1);
    assert.match(failures[0]?.message ?? "", /^up: .*can't be fetched/);
  });

  it("fails a granted Skill that the commit lacks, and names the plugin and the Skill", async () => {
    const upstream = repository("upstream", { other: "# other\n" });
    const failures = await checkPins({ marketplace: marketplace([{ name: "up", ...upstream }]), granted: ["up:tdd"] });
    assert.equal(failures.length, 1);
    assert.match(failures[0]?.message ?? "", /^up:tdd: .*missing at the pinned commit/);
  });

  it("fails changed content, and prints the stored hash and the computed hash", async () => {
    const upstream = repository("upstream", { tdd: "# tdd\n" });
    const stored = hashSkillFolder(join(upstream.path, "skills", "tdd"));
    const { sha } = commit(upstream.path, { tdd: "# tdd, changed\n" });
    const computed = hashSkillFolder(join(upstream.path, "skills", "tdd"));
    assert.notEqual(stored, computed);

    const failures = await checkPins({ marketplace: marketplace([{ name: "up", url: upstream.url, sha, hashes: { tdd: stored } }]), granted: ["up:tdd"] });
    assert.equal(failures.length, 1);
    const message = failures[0]?.message ?? "";
    assert.match(message, /^up:tdd: /);
    assert.ok(message.includes(stored), message);
    assert.ok(message.includes(computed), message);
  });

  it("reports two failing plugins in one result", async () => {
    const first = repository("first", { tdd: "# tdd\n" });
    const second = repository("second", { design: "# design\n" });
    const failures = await checkPins({
      marketplace: marketplace([
        { name: "one", url: first.url, sha: ZEROS },
        { name: "two", ...second, hashes: { design: "sha256:" + "0".repeat(64) } },
      ]),
      granted: ["one:tdd", "two:design"],
    });
    assert.deepEqual(
      failures.map((failure) => failure.plugin),
      ["one", "two"],
    );
  });

  it("leaves no temporary directory behind, even when a check fails", async () => {
    const upstream = repository("upstream", { tdd: "# tdd\n" });
    const destinations: string[] = [];
    const recording: FetchPinned = async (url, sha, destination) => {
      destinations.push(destination);
      await fetchPinned(url, sha, destination);
    };
    const failures = await checkPins({ marketplace: marketplace([{ name: "up", ...upstream, hashes: { tdd: "sha256:" + "0".repeat(64) } }]), granted: ["up:tdd"], fetch: recording });
    assert.equal(failures.length, 1);
    assert.equal(destinations.length, 1);
    for (const destination of destinations) assert.ok(!existsSync(dirname(destination)), `${dirname(destination)} remains`);
  });
});

describe("npx tsx scripts/check-pins.ts", () => {
  /** A marketplace file that pins the two Skills that the roles are granted to a local repository. */
  function fixture(hashes: Record<string, string> | undefined): string {
    const upstream = repository("upstream", { tdd: "# tdd\n", "codebase-design": "# design\n" });
    const stored = hashes ?? { tdd: hashSkillFolder(join(upstream.path, "skills", "tdd")), "codebase-design": hashSkillFolder(join(upstream.path, "skills", "codebase-design")) };
    const path = join(root, "marketplace.json");
    writeFileSync(path, JSON.stringify(marketplace([{ name: "mattpocock-skills", ...upstream, hashes: stored }])));
    return path;
  }

  function run(path: string) {
    return spawnSync(join(BASE, "node_modules", ".bin", "tsx"), [join(BASE, "scripts", "check-pins.ts"), path], { cwd: BASE, encoding: "utf8" });
  }

  it("exits 0 when every pin passes", () => {
    const result = run(fixture(undefined));
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it("exits with a nonzero status and names the failing Skill when a hash differs", () => {
    const result = run(fixture({ tdd: "sha256:" + "0".repeat(64), "codebase-design": "sha256:" + "1".repeat(64) }));
    assert.notEqual(result.status, 0);
    const output = result.stdout + result.stderr;
    assert.match(output, /mattpocock-skills:tdd/);
    assert.match(output, /mattpocock-skills:codebase-design/);
  });
});
