// Walks the repository's files for the tests that scan them and for the assign-id
// command, so all of them skip the same local entries (R-FACTORY-007).

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Entries that exist only in a local checkout: history, and what .gitignore lists. The walk can't
 * ask Git for its files, because the mutation gate runs the tests in a directory that Git ignores.
 */
const LOCAL_ENTRIES = new Set([".git", "node_modules", ".env", ".claude", ".scratch"]);

/** Files whose text names ids as examples or as history. */
const SKIPPED_FILES = ["CHANGELOG.md", "package-lock.json", "test/adrs.test.ts", "scripts/assign-adr-id.test.ts"];

/** Every file under `root` except the local ones, as a path relative to it that uses forward slashes. */
export function repositoryFiles(root: string): string[] {
  const walk = (directory: string): string[] =>
    readdirSync(directory).flatMap((entry) => {
      if (LOCAL_ENTRIES.has(entry)) return [];
      const path = join(directory, entry);
      return statSync(path).isDirectory() ? walk(path) : [relative(root, path).split("\\").join("/")];
    });
  return walk(root);
}

/** Every text file under `root`, as a path relative to it, except the skipped ones and `skip`. */
export function textFiles(root: string, skip: readonly string[] = []): string[] {
  const skipped = new Set([...SKIPPED_FILES, ...skip]);
  return repositoryFiles(root).filter((name) => !skipped.has(name) && !readFileSync(join(root, name)).includes(0));
}
