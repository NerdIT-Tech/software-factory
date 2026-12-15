// Holds docs/adrs/ to the form that R-FACTORY-007 sets: front matter, sections,
// rule lines, unique ids, and citations of ids that exist and still bind.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ADRS = join(root, "docs", "adrs");
const STATUSES = ["proposed", "accepted", "superseded", "deprecated"];
const RETIRED = ["superseded", "deprecated"];
const RULE_LINE = /^(MUST|MUST NOT|SHOULD): /;

interface Adr {
  file: string;
  path: string;
  id: unknown;
  status: unknown;
  frontMatter: boolean;
  body: string;
}

export function readAdr(file: string, text = readFileSync(join(ADRS, file), "utf8")): Adr {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  const data = match ? (parse(match[1] as string) as Record<string, unknown> | null) ?? {} : {};
  return { file, path: `docs/adrs/${file}`, id: data["id"], status: data["status"], frontMatter: match !== null, body: match?.[2] ?? text };
}

/** The problems with one ADR's own form. */
export function formProblems(adr: Adr): string[] {
  const problems: string[] = [];
  if (!adr.frontMatter) return [`${adr.path} has no front matter`];
  const number = /^(\d{4})-/.exec(adr.file)?.[1];
  if (typeof adr.id !== "string" || !/^R-FACTORY-\d{3}$/.test(adr.id)) {
    problems.push(`${adr.path} has the id ${String(adr.id)}, which is not R-FACTORY-NNN with digits (a leftover placeholder?)`);
  } else if (number === undefined || adr.id !== `R-FACTORY-${number.slice(1)}`) {
    problems.push(`${adr.path} has the id ${adr.id}, which doesn't match its file number`);
  }
  if (typeof adr.status !== "string" || !STATUSES.includes(adr.status)) {
    problems.push(`${adr.path} has the status ${String(adr.status)}, not one of ${STATUSES.join(", ")}`);
  }
  for (const heading of ["## Why", "## Verify"]) {
    if (!adr.body.split("\n").includes(heading)) problems.push(`${adr.path} has no "${heading}" section`);
  }
  const rules = adr.body.split("\n").filter((line) => /^(MUST|SHOULD)\b/.test(line));
  if (rules.length === 0) problems.push(`${adr.path} has no rule that starts with MUST:, MUST NOT:, or SHOULD:`);
  for (const line of rules) {
    if (!RULE_LINE.test(line)) problems.push(`${adr.path} has a rule line that doesn't start with "MUST: ", "MUST NOT: ", or "SHOULD: ": ${line.slice(0, 40)}`);
  }
  return problems;
}

/** The problems across all ADRs: duplicate ids. */
export function setProblems(adrs: Adr[]): string[] {
  const seen = new Map<string, string>();
  const problems: string[] = [];
  for (const adr of adrs) {
    if (typeof adr.id !== "string") continue;
    const first = seen.get(adr.id);
    if (first !== undefined) problems.push(`${adr.path} repeats the id ${adr.id} of ${first}`);
    else seen.set(adr.id, adr.path);
  }
  return problems;
}

/** Each citation of an id that is missing or retired, given the files of the tree. */
export function citationProblems(adrs: Adr[], files: { path: string; text: string }[]): string[] {
  const status = new Map(adrs.flatMap((adr) => (typeof adr.id === "string" ? [[adr.id, adr.status] as const] : [])));
  const problems: string[] = [];
  for (const { path, text } of files) {
    const own = adrs.find((adr) => adr.path === path)?.id;
    for (const id of new Set(text.match(/R-FACTORY-\d{3}/g) ?? [])) {
      if (id === own) continue;
      if (!status.has(id)) problems.push(`${path} cites ${id}, which is not in the tree`);
      else if (RETIRED.includes(status.get(id) as string)) problems.push(`${path} cites ${id}, which is ${String(status.get(id))}`);
    }
  }
  return problems;
}

const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", ".claude"]);
/** Files whose text names ids as examples or as history. */
const SKIPPED_FILES = new Set(["CHANGELOG.md", "package-lock.json", "test/adrs.test.ts", "scripts/assign-adr-id.test.ts"]);

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if (SKIPPED_DIRECTORIES.has(entry)) return [];
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return walk(path);
    const name = relative(root, path).split("\\").join("/");
    return SKIPPED_FILES.has(name) ? [] : [path];
  });
}

function treeFiles(): { path: string; text: string }[] {
  return walk(root).flatMap((path) => {
    const buffer = readFileSync(path);
    return buffer.includes(0) ? [] : [{ path: relative(root, path).split("\\").join("/"), text: buffer.toString("utf8") }];
  });
}

const adrs = readdirSync(ADRS).filter((name) => name.endsWith(".md")).map((file) => readAdr(file));

describe("docs/adrs/ (R-FACTORY-007)", () => {
  for (const adr of adrs) {
    it(`${adr.file} has the required form`, () => {
      assert.deepEqual(formProblems(adr), []);
    });
  }

  it("gives each ADR a unique id", () => {
    assert.deepEqual(setProblems(adrs), []);
  });

  it("cites only ids that are in the tree and still bind", () => {
    assert.deepEqual(citationProblems(adrs, treeFiles()), []);
  });
});

describe("the checks themselves (R-FACTORY-007)", () => {
  const good = "---\nid: R-FACTORY-009\nstatus: accepted\n---\n# T\n\nMUST: Do it.\n\n## Why\n\nBecause.\n\n## Verify\n\n    npm test\n";
  const adr = (text: string, file = "0009-x.md") => readAdr(file, text);

  it("passes a well-formed ADR", () => {
    assert.deepEqual(formProblems(adr(good)), []);
  });

  it("fails a leftover placeholder", () => {
    assert.equal(formProblems(adr(good.replace("R-FACTORY-009", "R-FACTORY-NNN"), "NNNN-x.md")).length > 0, true);
  });

  it("fails an id that doesn't match the file number", () => {
    assert.match(formProblems(adr(good, "0008-x.md")).join("\n"), /file number/);
  });

  it("fails a missing Verify section", () => {
    assert.match(formProblems(adr(good.replace("## Verify", "## Check"))).join("\n"), /"## Verify"/);
  });

  it("fails an unknown status and a rule line without its keyword", () => {
    assert.match(formProblems(adr(good.replace("accepted", "rejected"))).join("\n"), /status/);
    assert.match(formProblems(adr(good.replace("MUST: Do it.", "MUST Do it."))).join("\n"), /rule line/);
  });

  it("fails a duplicate id", () => {
    assert.equal(setProblems([adr(good), adr(good, "0010-y.md")]).length, 1);
  });

  it("fails a citation of an id that doesn't exist or is retired", () => {
    const retired = adr(good.replace("accepted", "superseded").replace("009", "008"), "0008-old.md");
    const files = [{ path: "shared/a.ts", text: "R-FACTORY-009 R-FACTORY-008 R-FACTORY-077" }, { path: "docs/adrs/0009-x.md", text: "R-FACTORY-009" }];
    assert.deepEqual(citationProblems([adr(good), retired], files), [
      "shared/a.ts cites R-FACTORY-008, which is superseded",
      "shared/a.ts cites R-FACTORY-077, which is not in the tree",
    ]);
  });
});
