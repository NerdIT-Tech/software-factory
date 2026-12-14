// Checks that a Skill the base owns has the ICM form that R-FACTORY-006 requires:
// a short SKILL.md that routes, content in references/, links that resolve, a
// named check, and a size that one step can load.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

/** ICM's limit for an entry file that only routes. */
export const MAX_SKILL_LINES = 60;

/** About 8,000 tokens at four characters a token: what one step may load. */
export const MAX_SKILL_CHARACTERS = 32_000;

/** Returns each way the Skill in `directory` breaks the ICM form. An empty list means it complies. */
export function skillFormProblems(directory: string): string[] {
  const name = basename(directory);
  const entryPath = join(directory, "SKILL.md");
  if (!existsSync(entryPath)) return [`${name}: has no SKILL.md`];

  const problems: string[] = [];
  const entry = readFileSync(entryPath, "utf8");
  const lines = entry.split("\n").length;
  if (lines > MAX_SKILL_LINES) problems.push(`${name}: SKILL.md has ${lines} lines, more than ${MAX_SKILL_LINES}`);

  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(entry)?.[1] ?? "";
  if (!new RegExp(`^name: ${name}$`, "m").test(frontmatter)) problems.push(`${name}: the frontmatter needs "name: ${name}"`);
  if (!/^description: \S/m.test(frontmatter)) problems.push(`${name}: the frontmatter needs a description`);
  if (!/^## Check$/m.test(entry)) problems.push(`${name}: SKILL.md needs a "## Check" section that names the check that ends it`);

  for (const item of readdirSync(directory)) {
    if (item !== "SKILL.md" && item !== "references") problems.push(`${name}: ${item} belongs in references/`);
  }

  const files = [entryPath, ...markdownFiles(join(directory, "references"))];
  let characters = 0;
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    characters += text.length;
    for (const target of relativeLinks(text)) {
      if (!existsSync(resolve(dirname(file), target))) problems.push(`${name}: ${file.slice(directory.length + 1)} links to ${target}, which doesn't exist`);
    }
  }
  if (characters > MAX_SKILL_CHARACTERS) problems.push(`${name}: holds ${characters} characters, more than the ${MAX_SKILL_CHARACTERS} that one step may load`);
  return problems;
}

function markdownFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return markdownFiles(path);
    return entry.endsWith(".md") ? [path] : [];
  });
}

/** The targets of Markdown links that point at a file, without any `#fragment`. */
function relativeLinks(text: string): string[] {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((match) => (match[1] ?? "").split("#")[0] ?? "")
    .filter((target) => target !== "" && !/^[a-z][a-z0-9+.-]*:/i.test(target));
}
