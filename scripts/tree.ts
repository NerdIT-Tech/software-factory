// Walks the repository's text files for the ADR tests and the assign-id command, so both skip the same files (R-FACTORY-007).

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** Directories that hold no citations: dependencies, history, and local agent worktrees. */
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", ".claude"]);

/** Files whose text names ids as examples or as history. */
const SKIPPED_FILES = ["CHANGELOG.md", "package-lock.json", "test/adrs.test.ts", "scripts/assign-adr-id.test.ts"];

/** Every text file under `root`, as a path relative to it, except the skipped ones and `skip`. */
export function textFiles(root: string, skip: readonly string[] = []): string[] {
  const skipped = new Set([...SKIPPED_FILES, ...skip]);
  const walk = (directory: string): string[] =>
    readdirSync(directory).flatMap((entry) => {
      if (SKIPPED_DIRECTORIES.has(entry)) return [];
      const path = join(directory, entry);
      if (statSync(path).isDirectory()) return walk(path);
      const name = relative(root, path).split("\\").join("/");
      return skipped.has(name) || readFileSync(path).includes(0) ? [] : [name];
    });
  return walk(root);
}
