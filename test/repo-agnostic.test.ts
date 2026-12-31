// The base must stay free of anything specific to the organization that owns it
// or to the repositories that adopt it. Only the Repository config, which
// lives in .factory/, may name a repository and its domain. Documentation may
// name the owner and the adopters, so this test scans code, prompts, and
// tests, not Markdown. The terms are built from parts, so this file
// doesn't contain them.
//
// R-FACTORY-001 binds what the package ships. This repository's own .github/
// workflows run the factory on itself and aren't shipped, so they may name the
// owner, for example to call its shared actions. A reusable workflow that the
// package ships lives outside .github/ and stays under the rule.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { repositoryFiles } from "../scripts/tree.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Directories that hold no shipped code: the development container, this repository's own workflows, the Repository config, and documentation. */
const SKIPPED_DIRECTORIES = new Set([`.${["dev", "container"].join("")}`, ".github", ".factory", "docs"]);

/** Files that hold no base code: Markdown, the license, lockfiles, and release bookkeeping. */
const SKIPPED_FILE = /\.md$|^LICENSE$|^package-lock\.json$|^\.release-please-.*\.json$/;

const files = repositoryFiles(root).filter((path) => {
  const directories = path.split("/");
  const name = directories.pop() ?? "";
  return !SKIPPED_FILE.test(name) && !directories.some((directory) => SKIPPED_DIRECTORIES.has(directory));
});

/** Each forbidden term, with the pattern that finds it. */
const FORBIDDEN: readonly { term: string; pattern: RegExp }[] = [
  // The organization that owns the base.
  { term: "the owner's name", pattern: new RegExp(["nerd", "it"].join(""), "i") },
  // The repositories that adopt the base, and the domain they work in.
  { term: "an adopter's domain", pattern: new RegExp(["dev", "container"].join(""), "i") },
];

/**
 * The one place that may name the owner: the package name in the manifest,
 * `@<owner>/software-factory`, which is the public identity that adopters
 * install. This removes only that `"name"` field before the scan, so every
 * other mention in the manifest still fails the check.
 */
function withoutPackageName(path: string, text: string): string {
  return path === "package.json" ? text.replace(/"name": "@[^/"]+\/software-factory"/, '"name": ""') : text;
}

describe("the factory base", () => {
  it("has code to check", () => {
    assert.ok(files.includes("run.ts"));
  });

  it("names neither its owner nor an adopter outside .github/ and .factory/", () => {
    const hits = files.flatMap((path) => {
      const text = withoutPackageName(path, readFileSync(join(root, path), "utf8"));
      return FORBIDDEN.filter(({ pattern }) => pattern.test(text)).map(({ term }) => `${path}: ${term}`);
    });
    assert.deepEqual(hits, []);
  });
});
