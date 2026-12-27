// The coverage and mutation commands must keep checking what a maintainer
// relies on: which files each one covers, and the floor that fails it. These
// tests read the configuration as data. They run neither tool, because that is
// slow and the commands themselves are the check.

import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

interface Manifest {
  readonly scripts: Readonly<Record<string, string>>;
  readonly c8: Readonly<Record<string, unknown>>;
}

const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Manifest;

const policyModules = JSON.parse(readFileSync(join(root, "policy-modules.json"), "utf8")) as readonly string[];

interface MutationConfig {
  readonly mutate: readonly string[];
  readonly thresholds: { readonly break: number };
  readonly tap: { readonly testFiles: readonly string[] };
  readonly tempDirName: string;
  readonly htmlReporter: { readonly fileName: string };
}

// The path is a variable because TypeScript has no declarations for the JavaScript configuration.
const strykerConfig = new URL("../stryker.config.mjs", import.meta.url).href;
const { default: stryker } = (await import(strykerConfig)) as { default: MutationConfig };

/** Returns the repository files that match any of `patterns`, sorted. */
function filesMatching(patterns: readonly string[]): string[] {
  return globSync([...patterns], { cwd: root, exclude: (path) => path === "node_modules" }).sort();
}

/** Returns the test files that an npm script passes to the test runner as quoted globs. */
function testFilesOf(script: string): string[] {
  const command = manifest.scripts[script];
  assert.ok(command !== undefined, `package.json has no "${script}" script`);
  return filesMatching([...command.matchAll(/"([^"]+)"/g)].map(([, pattern]) => pattern as string));
}

describe("the coverage command", () => {
  it("runs the test runner under c8, with no flag that overrides the configured floors", () => {
    assert.match(manifest.scripts["coverage"] ?? "", /^c8 tsx --test /);
  });

  it("runs every test file that `npm test` runs, except the test that spawns the CLI", () => {
    const expected = testFilesOf("test").filter((path) => path !== "test/cli.test.ts");
    assert.ok(expected.includes("test/quality-gates.test.ts"));
    assert.deepEqual(testFilesOf("coverage"), expected);
  });

  it("fails below 95% of lines or 90% of branches", () => {
    const { "check-coverage": checks, lines, branches } = manifest.c8;
    assert.deepEqual({ checks, lines, branches }, { checks: true, lines: 95, branches: 90 });
  });
});

describe("the policy module list", () => {
  it("names 12 source files that exist, each one once", () => {
    assert.equal(policyModules.length, 12);
    assert.equal(new Set(policyModules).size, 12);
    for (const path of policyModules) {
      assert.match(path, /^(?!.*\.test\.ts$).+\.ts$/);
      assert.ok(existsSync(join(root, path)), `${path} doesn't exist`);
    }
  });
});

describe("the mutation command", () => {
  it("runs Stryker", () => {
    assert.equal(manifest.scripts["mutation"], "stryker run");
  });

  it("mutates the policy modules, and names no other source file", () => {
    assert.deepEqual(stryker.mutate, policyModules);
    const source = readFileSync(join(root, "stryker.config.mjs"), "utf8");
    const paths = [...source.matchAll(/["'`]([^"'`\n]+\.ts)["'`]/g)].map(([, path]) => path as string);
    assert.deepEqual(paths.filter((path) => !path.endsWith(".test.ts")), []);
  });

  it("runs the same test files as the coverage command, except the test that compiles the source files", () => {
    // Stryker rewrites the source files, so their types no longer compile or compare.
    const compiles = ".factory/published-surface.test.ts";
    assert.ok(testFilesOf("coverage").includes(compiles));
    assert.deepEqual(filesMatching(stryker.tap.testFiles), testFilesOf("coverage").filter((path) => path !== compiles));
  });

  it("fails below a 65% mutation score", () => {
    assert.equal(stryker.thresholds.break, 65);
  });
});

describe("the files that the commands write", () => {
  // Anywhere else, a leftover report or sandbox fails the tests that scan for label spellings, rule ids, and names.
  it("stay under node_modules", () => {
    for (const path of [manifest.c8["reports-dir"], stryker.tempDirName, stryker.htmlReporter.fileName]) {
      assert.match(String(path), /^node_modules\//);
    }
  });
});
