// The dead-code command must keep finding what it exists to find. Each test
// plants violations in a temporary copy of the repository, runs
// `npm run dead-code` there with the repository's own configuration, and checks
// what the command reports. Nothing is planted in the working copy, so the real
// command never sees a violation from here.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Top-level directories that aren't part of the repository's code. Each copy links to `node_modules` instead. */
const NOT_COPIED = new Set(["node_modules", ".git", ".claude", ".scratch"]);

const copies: string[] = [];

/** Copies the repository to a temporary directory, and returns its path. */
function copyRepository(): string {
  const copy = mkdtempSync(join(tmpdir(), "dead-code-"));
  copies.push(copy);
  cpSync(root, copy, { recursive: true, filter: (source) => !NOT_COPIED.has(relative(root, source)) });
  symlinkSync(join(root, "node_modules"), join(copy, "node_modules"), "dir");
  return copy;
}

/** Writes `text` to `path` in `copy`, and creates the directories that it needs. */
function plant(copy: string, path: string, text: string): void {
  mkdirSync(dirname(join(copy, path)), { recursive: true });
  writeFileSync(join(copy, path), text);
}

interface Run {
  readonly failed: boolean;
  readonly stdout: string;
  /** Everything that the command printed, for a failure message. */
  readonly output: string;
}

/** Runs `npm run dead-code` in `copy`, with `args` added to the command. */
function runDeadCode(copy: string, ...args: readonly string[]): Promise<Run> {
  // The coverage command sets NODE_V8_COVERAGE, and coverage of knip itself isn't wanted.
  const env = { ...process.env };
  delete env["NODE_V8_COVERAGE"];
  return new Promise((resolve) => {
    execFile("npm", ["run", "--silent", "dead-code", "--", ...args], { cwd: copy, env }, (error, stdout, stderr) => {
      resolve({ failed: error !== null, stdout, output: stdout + stderr });
    });
  });
}

/** Returns each finding in a JSON report, as `<kind> <file> <name>`. For an unused file, the name is the file. */
function findingsOf(report: string): string[] {
  const { issues } = JSON.parse(report) as { issues: readonly Readonly<Record<string, unknown>>[] };
  return issues.flatMap((issue) =>
    Object.entries(issue).flatMap(([kind, found]) =>
      Array.isArray(found) ? (found as { name: string }[]).map(({ name }) => `${kind} ${String(issue["file"])} ${name}`) : [],
    ),
  );
}

after(() => {
  for (const copy of copies) rmSync(copy, { recursive: true, force: true });
});

describe("the dead-code command", () => {
  it("passes on the unchanged repository", async () => {
    const { failed, output } = await runDeadCode(copyRepository());
    assert.equal(failed, false, output);
  });

  it("fails when an exception is no longer needed", async () => {
    const copy = copyRepository();
    // An import makes the package a dependency that knip can see, so its exception has no effect.
    appendFileSync(join(copy, "cli.ts"), `import "@anthropic-ai/claude-code";\n`);
    const { failed, output } = await runDeadCode(copy);
    assert.equal(failed, true, output);
    assert.match(output, /Configuration hints \(1\)\n.*claude-code .*ignoreDependencies/);
    assert.doesNotMatch(output, /^Unused|^Unlisted/m);
  });
});

describe("the dead-code command on planted violations", () => {
  let run: Run;
  let findings: readonly string[];

  before(async () => {
    const copy = copyRepository();

    // Violations.
    plant(copy, "shared/planted-file.ts", "export const value = 1;\n");
    plant(
      copy,
      "shared/planted.ts",
      [
        "export const usedNowhere = 1;",
        "export const usedInThisFile = 2;",
        "export type TypeUsedNowhere = string;",
        "export const usedByTest = usedInThisFile + 1;",
        "",
      ].join("\n"),
    );
    const manifest = JSON.parse(readFileSync(join(copy, "package.json"), "utf8")) as { dependencies: Record<string, string> };
    manifest.dependencies["planted-dependency"] = "1.0.0";
    plant(copy, "package.json", JSON.stringify(manifest, null, 2));

    // Code that the command accepts.
    plant(copy, "shared/planted.test.ts", `import { usedByTest } from "./planted.ts";\n\nconsole.log(usedByTest);\n`);
    appendFileSync(join(copy, "testing.ts"), "export const plantedPublicExport = 1;\n");

    // Another checkout. Its test uses the planted dependency, which must not hide that finding. Its
    // tool configuration refers to a package that no manifest lists.
    for (const directory of [".claude/worktrees/other", ".scratch"]) {
      plant(copy, `${directory}/source.ts`, "export const usedNowhere = 1;\n");
      plant(copy, `${directory}/source.test.ts`, `import "planted-dependency";\nimport "./stryker.config.mjs";\n`);
      plant(copy, `${directory}/stryker.config.mjs`, `import "unlisted-package";\n\nexport default {};\n`);
    }

    run = await runDeadCode(copy, "--reporter", "json");
    findings = findingsOf(run.stdout);
  });

  it("fails", () => {
    assert.equal(run.failed, true, run.output);
  });

  it("reports a file that nothing imports", () => {
    assert.ok(findings.includes("files shared/planted-file.ts shared/planted-file.ts"), run.output);
  });

  it("reports an export that nothing uses", () => {
    assert.ok(findings.includes("exports shared/planted.ts usedNowhere"), run.output);
  });

  it("reports an export that only its own file uses", () => {
    assert.ok(findings.includes("exports shared/planted.ts usedInThisFile"), run.output);
  });

  it("reports an exported type that nothing uses", () => {
    assert.ok(findings.includes("types shared/planted.ts TypeUsedNowhere"), run.output);
  });

  it("reports a dependency that nothing uses, even when another checkout uses it", () => {
    assert.ok(findings.includes("dependencies package.json planted-dependency"), run.output);
  });

  it("accepts an export that only a test imports", () => {
    assert.deepEqual(findings.filter((finding) => finding.includes("usedByTest")), []);
  });

  it("accepts a new export in testing.ts", () => {
    assert.deepEqual(findings.filter((finding) => finding.includes("testing.ts")), []);
  });

  it("reports nothing from .claude/ or .scratch/", () => {
    assert.deepEqual(findings.filter((finding) => /\.claude|\.scratch|unlisted-package/.test(finding)), []);
  });

  it("reports nothing else", () => {
    assert.equal(findings.length, 5, run.output);
  });
});
