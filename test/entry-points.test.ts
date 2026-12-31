// The base's public surface is two entry points, contract.ts and testing.ts.
// Files in .factory/ (the Repository config) may import from the base only
// through them, so that renaming an internal file never breaks an adopter.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { repositoryFiles } from "../scripts/tree.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const factory = join(root, ".factory");
const entryPoints = new Set([join(root, "contract.ts"), join(root, "testing.ts")]);

const sources = repositoryFiles(root).filter((path) => path.startsWith(".factory/") && path.endsWith(".ts"));

/** Every module specifier that `source` imports, re-exports from, or loads dynamically. */
function specifiersIn(source: string): string[] {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;
  return [...source.matchAll(pattern)].map((match) => match[1] as string);
}

/** Whether `target` is a file of the base other than an entry point or a file of the Repository config. */
function isInternalToBase(target: string): boolean {
  const insideFactory = target === factory || target.startsWith(factory + "/");
  return !insideFactory && !entryPoints.has(target);
}

describe(".factory/ imports from the base", () => {
  it("has source files to check", () => {
    assert.ok(sources.length > 0);
  });

  it("only through contract.ts and testing.ts", () => {
    const hits = sources.flatMap((path) =>
      specifiersIn(readFileSync(join(root, path), "utf8"))
        .filter((specifier) => specifier.startsWith("."))
        .filter((specifier) => isInternalToBase(resolve(root, dirname(path), specifier)))
        .map((specifier) => `${path}: ${specifier}`),
    );
    assert.deepEqual(hits, []);
  });
});
