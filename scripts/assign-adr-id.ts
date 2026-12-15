// Gives a draft ADR the next free id (R-FACTORY-007). Run it right before you
// merge the pull request that adds the draft: `npm run adr:assign [-- <pr>]`.

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { textFiles } from "./tree.ts";

const PLACEHOLDER_ID = "R-FACTORY-NNN";
const PLACEHOLDER_NUMBER = "NNNN";
const ADRS = "docs/adrs";

/** Files that name the placeholder as text, and so stay as they are. */
const SKIPPED_FILES = ["docs/adrs/0007-adr-process.md", "scripts/assign-adr-id.ts", "skills/writing-standard/references/forms.md"];

export interface Assignment {
  id: string;
  /** The draft's new file name, such as `0008-slug.md`. */
  fileName: string;
}

/** Gives every placeholder in `text` the assigned id and file number. */
export function fillPlaceholder(text: string, { id, fileName }: Assignment): string {
  return text.replaceAll(PLACEHOLDER_ID, id).replaceAll(`${PLACEHOLDER_NUMBER}-`, `${fileName.slice(0, 4)}-`);
}

/** Finds the next free id and the draft's new name, without changing anything. Throws unless exactly one draft exists. */
export function planAssignment(root: string): Assignment & { draft: string } {
  const files = readdirSync(join(root, ADRS)).filter((name) => name.endsWith(".md"));
  const drafts = files.filter((name) => name.startsWith(`${PLACEHOLDER_NUMBER}-`));
  if (drafts.length !== 1) {
    throw new Error(`Expected exactly one draft ADR named ${PLACEHOLDER_NUMBER}-*.md in ${ADRS}, found ${drafts.length}.`);
  }
  const taken = files.flatMap((name) => {
    const match = /^(\d{4})-/.exec(name);
    return match?.[1] === undefined ? [] : [Number(match[1])];
  });
  const number = String(Math.max(0, ...taken) + 1).padStart(4, "0");
  // An id has three digits, so the file number can't pass 0999.
  if (Number(number) > 999) throw new Error(`No free id is left: an id has three digits.`);
  const draft = drafts[0] as string;
  return { draft, id: `R-FACTORY-${number.slice(1)}`, fileName: `${number}${draft.slice(PLACEHOLDER_NUMBER.length)}` };
}

/** Renames the draft and fills the placeholder in every text file of the tree. */
export function applyAssignment(root: string, { draft, ...assignment }: Assignment & { draft: string }): void {
  renameSync(join(root, ADRS, draft), join(root, ADRS, assignment.fileName));
  for (const name of textFiles(root, SKIPPED_FILES)) {
    const path = join(root, name);
    const before = readFileSync(path, "utf8");
    const after = fillPlaceholder(before, assignment);
    if (after !== before) writeFileSync(path, after);
  }
}

/** Assigns the next free id in the tree at `root` and returns it. */
export function assignAdrId(root: string): Assignment {
  const { draft, ...assignment } = planAssignment(root);
  applyAssignment(root, { draft, ...assignment });
  return assignment;
}

function gh(...args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf8" });
}

function main(): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const pr = process.argv[2];
  const plan = planAssignment(root);
  const { id, fileName } = plan;
  // Neither order is atomic. A rerun after a failure plans from the tree, so it picks the same id and fills the same text again.
  // Update the pull request first, so a failed `gh` call leaves the draft in place for a rerun.
  if (pr !== undefined) {
    const { title, body } = JSON.parse(gh("pr", "view", pr, "--json", "title,body")) as { title: string; body: string };
    gh("pr", "edit", pr, "--title", fillPlaceholder(title, plan), "--body", fillPlaceholder(body, plan));
    console.log(`Updated pull request #${pr}.`);
  }
  applyAssignment(root, plan);
  console.log(`Assigned ${id} to docs/adrs/${fileName}.`);
  if (pr === undefined) console.log("Pass the pull request number to update its title and body too.");
  else console.log("Commit and push the changes.");
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) main();
