// The base must stay free of anything specific to the repository it runs in,
// so that it can later move into a package that other repositories share.
// Only the repository config, which lives outside the base in .factory/, may
// name the repository, its components, or its domain. This test derives those
// names at run time, so it doesn't spell them itself.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { WORKFLOW_FILES } from "../shared/workflows.ts";

const base = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(base, "..");

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if (entry === "node_modules") return [];
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/**
 * The repository's owner and name, from the Actions environment or the origin
 * remote. Throws when neither names it, so the check never passes by skipping.
 */
function repositoryNames(): string[] {
  let slug = process.env["GITHUB_REPOSITORY"] ?? "";
  if (slug === "") {
    try {
      const url = execFileSync("git", ["-C", root, "remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      slug = /[:/]([^/:]+\/[^/]+?)(?:\.git)?$/.exec(url)?.[1] ?? "";
    } catch {
      slug = "";
    }
  }
  const names = slug.split("/").filter((part) => part !== "");
  if (names.length !== 2) {
    throw new Error("can't name the repository to check against: set GITHUB_REPOSITORY to owner/name, or add an origin remote");
  }
  return names;
}

/** The component ids: one per directory under src/. */
function componentIds(): string[] {
  const src = join(root, "src");
  return existsSync(src) ? readdirSync(src).filter((entry) => statSync(join(src, entry)).isDirectory()) : [];
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each forbidden term, with the pattern that finds it. */
function forbidden(): { term: string; pattern: RegExp }[] {
  // The domain word is built from parts, so this file doesn't contain it.
  const domain = ["dev", "container"].join("");
  return [
    { term: domain, pattern: new RegExp(escape(domain), "i") },
    ...repositoryNames().map((name) => ({ term: name, pattern: new RegExp(escape(name), "i") })),
    ...componentIds().map((id) => ({ term: id, pattern: new RegExp(`(?<![\\w-])${escape(id)}(?![\\w-])`) })),
  ];
}

/**
 * The one place the base may name the owner: the package name, in the manifest
 * and its lockfile entry. The package name `@<owner>/software-factory` is the
 * public identity that adopters install, so it can't avoid the owner. This
 * removes only that `"name"` field before the scan, so every other mention in
 * those two files still fails the check.
 */
const PACKAGE_FILES = new Set([join(base, "package.json"), join(base, "package-lock.json")]);
function withoutPackageName(path: string, text: string): string {
  if (!PACKAGE_FILES.has(path)) return text;
  return text.replace(/"name": "@[^/"]+\/software-factory"/g, '"name": ""');
}

describe("the factory base", () => {
  it("finds component ids to check against", () => {
    assert.ok(componentIds().length > 0, "expected at least one directory under src/");
  });

  it("finds the repository's owner and name to check against", () => {
    assert.equal(repositoryNames().length, 2);
  });

  it("names no repository, component, or domain outside .factory/, nor in its workflows", () => {
    const terms = forbidden();
    const workflows = Object.values(WORKFLOW_FILES).map((name) => join(root, ".github", "workflows", name));
    const hits = [...walk(base), ...workflows].flatMap((path) => {
      const text = withoutPackageName(path, readFileSync(path, "utf8"));
      return terms.filter(({ pattern }) => pattern.test(text)).map(({ term }) => `${relative(root, path)}: ${term}`);
    });
    assert.deepEqual(hits, []);
  });
});
