// Gives a draft ADR the next free id (R-FACTORY-007). Run it right before you
// merge the pull request that adds the draft: `npm run adr:assign [-- <pr>]`.

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const PLACEHOLDER_ID = "R-FACTORY-NNN";
const PLACEHOLDER_NUMBER = "NNNN";
const ADRS = "docs/adrs";

/** Directories that hold no citations. */
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", ".claude"]);

/** Files that name the placeholder as text, or hold history, and so stay as they are. */
const SKIPPED_FILES = new Set([
  "CHANGELOG.md",
  "package-lock.json",
  "docs/adrs/0007-adr-process.md",
  "scripts/assign-adr-id.ts",
  "scripts/assign-adr-id.test.ts",
  "test/adrs.test.ts",
]);

export interface Assignment {
  id: string;
  /** The draft's new file name, such as `0008-slug.md`. */
  fileName: string;
}

function walk(root: string, directory = root): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if (SKIPPED_DIRECTORIES.has(entry)) return [];
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return walk(root, path);
    return SKIPPED_FILES.has(relative(root, path).split("\\").join("/")) ? [] : [path];
  });
}

function isText(content: Buffer): boolean {
  return !content.includes(0);
}

/** Gives every placeholder in `text` the assigned id and file number. */
export function fillPlaceholder(text: string, { id, fileName }: Assignment): string {
  return text.replaceAll(PLACEHOLDER_ID, id).replaceAll(`${PLACEHOLDER_NUMBER}-`, `${fileName.slice(0, 4)}-`);
}

/** Assigns the next free id in the tree at `root` and returns it. Throws unless exactly one draft exists. */
export function assignAdrId(root: string): Assignment {
  const directory = join(root, ADRS);
  const files = readdirSync(directory).filter((name) => name.endsWith(".md"));
  const drafts = files.filter((name) => name.startsWith(`${PLACEHOLDER_NUMBER}-`));
  if (drafts.length !== 1) {
    throw new Error(`Expected exactly one draft ADR named ${PLACEHOLDER_NUMBER}-*.md in ${ADRS}, found ${drafts.length}.`);
  }

  const taken = files.flatMap((name) => {
    const match = /^(\d{4})-/.exec(name);
    return match?.[1] === undefined ? [] : [Number(match[1])];
  });
  const number = String(Math.max(0, ...taken) + 1).padStart(4, "0");
  const draft = drafts[0] as string;
  const assignment: Assignment = {
    id: `R-FACTORY-${number.slice(1)}`,
    fileName: `${number}${draft.slice(PLACEHOLDER_NUMBER.length)}`,
  };

  renameSync(join(directory, draft), join(directory, assignment.fileName));
  for (const path of walk(root)) {
    const content = readFileSync(path);
    if (!isText(content)) continue;
    const before = content.toString("utf8");
    const after = fillPlaceholder(before, assignment);
    if (after !== before) writeFileSync(path, after);
  }
  return assignment;
}

function gh(...args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf8" });
}

function main(): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const pr = process.argv[2];
  const assignment = assignAdrId(root);
  console.log(`Assigned ${assignment.id} to docs/adrs/${assignment.fileName}.`);
  if (pr === undefined) {
    console.log("Pass the pull request number to update its title and body too.");
    return;
  }
  const { title, body } = JSON.parse(gh("pr", "view", pr, "--json", "title,body")) as { title: string; body: string };
  gh("pr", "edit", pr, "--title", fillPlaceholder(title, assignment), "--body", fillPlaceholder(body, assignment));
  console.log(`Updated pull request #${pr}. Commit and push the changes.`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) main();
