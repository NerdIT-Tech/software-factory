// The base's public surface is two entry points, contract.ts and testing.ts.
// Files in .factory/ (the Repository config) may import from the base only
// through them, so that renaming an internal file never breaks an adopter.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const base = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = base;
const factory = join(root, ".factory");
const entryPoints = new Set([join(base, "contract.ts"), join(base, "testing.ts")]);

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if (entry === "node_modules") return [];
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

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
    assert.ok(walk(factory).some((path) => path.endsWith(".ts")));
  });

  it("only through contract.ts and testing.ts", () => {
    const hits = walk(factory)
      .filter((path) => path.endsWith(".ts"))
      .flatMap((path) =>
        specifiersIn(readFileSync(path, "utf8"))
          .filter((specifier) => specifier.startsWith("."))
          .filter((specifier) => isInternalToBase(resolve(dirname(path), specifier)))
          .map((specifier) => `${relative(root, path)}: ${specifier}`),
      );
    assert.deepEqual(hits, []);
  });
});
