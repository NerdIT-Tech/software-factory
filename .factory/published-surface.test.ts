// The published-surface door rule, tested through its public interface: the
// base reader serves this repository's real files, and the head reader serves
// the same files with one edit. The rule compiles declarations, so each case
// that reaches the comparison takes a few seconds.

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { RevisionReader } from "../contract.ts";
import { config } from "./config.ts";
import { PUBLISHED_SURFACE, publishedSurface, surfaceLabels } from "./published-surface.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

interface Edit {
  readonly file: string;
  readonly from: string;
  readonly to: string;
}

/** Serves this repository's files at the current revision, with each edit applied. */
function reader(edits: readonly Edit[] = []): RevisionReader {
  return {
    async readFile(path) {
      let text: string;
      try {
        text = readFileSync(`${ROOT}${path}`, "utf8");
      } catch {
        return undefined;
      }
      for (const edit of edits.filter((candidate) => candidate.file === path)) {
        assert.ok(text.includes(edit.from), `${path} no longer contains the text that the test edits: ${edit.from}`);
        text = text.replace(edit.from, edit.to);
      }
      return text;
    },
    async list(dir) {
      return readdirSync(`${ROOT}${dir}`);
    },
  };
}

const verdictFor = (paths: readonly string[], edit?: Edit) => publishedSurface({ base: reader(), head: reader(edit === undefined ? [] : [edit]), paths });

describe("a change to the Repository config contract", () => {
  const file = "shared/config.ts";

  it("is one-way when a field is added, and names the declaration", async () => {
    const result = await verdictFor([file], { file, from: "  readonly defaultBranch: string;\n", to: "  readonly defaultBranch: string;\n  readonly extra: string;\n" });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /RepoConfig/);
  });

  it("is one-way when a field is removed", async () => {
    const result = await verdictFor([file], { file, from: "  readonly priorityLabels: readonly string[];\n", to: "" });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /RepoConfig/);
  });

  it("is one-way when a field changes", async () => {
    const result = await verdictFor([file], { file, from: "  readonly defaultBranch: string;", to: "  readonly defaultBranch: `release/${string}`;" });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /RepoConfig/);
  });

  it("is one-way when a callback is added", async () => {
    const result = await verdictFor([file], { file, from: "  prScope(paths: readonly string[]): ScopeResult;", to: "  prScope(paths: readonly string[]): ScopeResult;\n  extra(): void;" });
    assert.equal(result?.door, "one-way");
  });

  it("is one-way when a callback is removed", async () => {
    const result = await verdictFor([file], { file, from: "  prScope(paths: readonly string[]): ScopeResult;\n", to: "" });
    assert.equal(result?.door, "one-way");
  });

  it("is one-way when a callback changes", async () => {
    const result = await verdictFor([file], { file, from: "  prScope(paths: readonly string[]): ScopeResult;", to: "  prScope(paths: string): ScopeResult;" });
    assert.equal(result?.door, "one-way");
  });

  it("is one-way when a compatible, optional field is added", async () => {
    const result = await verdictFor([file], { file, from: "  readonly defaultBranch: string;\n", to: "  readonly defaultBranch: string;\n  readonly extra?: string;\n" });
    assert.equal(result?.door, "one-way");
  });
});

describe("a change to the location of the Repository config file", () => {
  it("is one-way, and names the declaration", async () => {
    const file = "shared/load-config.ts";
    const result = await verdictFor([file], { file, from: 'export const CONFIG_PATH = ".factory/config.ts";', to: 'export const CONFIG_PATH = ".factory/repo-config.ts";' });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /CONFIG_PATH/);
  });
});

describe("a change to the Job manifest", () => {
  const file = "shared/manifest.ts";

  it("is one-way when spec:fetch goes from issues: read to issues: write", async () => {
    const fetchBlock = /"spec:fetch": \{[^]*?permissions: \{ contents: "read", issues: "write" \}/.exec(readFileSync(`${ROOT}${file}`, "utf8"))?.[0];
    assert.ok(fetchBlock, "the spec:fetch entry has the permissions that the test expects");
    const read = { file, from: fetchBlock, to: fetchBlock.replace('issues: "write"', 'issues: "read"') };
    const result = await publishedSurface({ base: reader([read]), head: reader(), paths: [file] });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /MANIFEST/);
  });

  it("is one-way when a shared environment variable is added", async () => {
    const result = await verdictFor([file], { file, from: "APP_TOKEN: optionalInput() }", to: "APP_TOKEN: optionalInput(), EXTRA: optionalInput() }" });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /SHARED_ENV/);
  });
});

describe("a change to the Test support", () => {
  const host = "test/fake-host.ts";
  const harness = "test/harness.ts";
  const file = "testing.ts";

  for (const [what, edit] of [
    ["the result of a published member changes", { file: host, from: "pushes: { localRef: string; branch: string }[] = [];", to: "pushes: { localRef: string; branch: string | undefined }[] = [];" }],
    ["a published member needs more input", { file: host, from: "  prForBranch(branch: string)", to: "  prForBranch(branch: string, state: string)" }],
    ["a published member takes less input", { file: host, from: "  prForBranch(branch: string)", to: "  prForBranch(branch: `agent/${string}`)" }],
    ["a published member goes away", { file: host, from: "  takeDispatches():", to: "  drainDispatches():" }],
    ["a field that an Adopter reads changes", { file: host, from: "  comments: string[];\n  commentRecords", to: "  comments: (string | undefined)[];\n  commentRecords" }],
  ] as const) {
    it(`is one-way when ${what} in the fake host, because the fake host no longer implements the published type`, async () => {
      const result = await verdictFor([edit.file], edit);
      assert.equal(result?.door, "one-way");
      assert.match(result.reason, /check failed .*'FakeHost'/);
    });
  }

  it("is one-way when a type that testing.ts re-exports from the fake host changes, and names the declaration", async () => {
    const result = await verdictFor([host], { file: host, from: "export type Files = Readonly<Record<string, string | null>>;", to: "export type Files = Readonly<Record<string, string>>;" });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /changes the published surface: .*Files/);
  });

  for (const [what, edit, name] of [
    ["a member is published", { file, from: "  readonly appSlug: string;", to: "  readonly appSlug: string;\n  readonly repository: string;" }, /FakeHost/],
    ["a reply builder's input changes", { file, from: "  readonly oneWay?: string;", to: "  readonly oneWay?: string;\n  readonly extra?: string;" }, /ReviewerVerdict/],
    ["a Flow's options change", { file, from: "config: RepoConfig, prNumber: number)", to: "config: RepoConfig, prNumber: number, runId?: string)" }, /runReview/],
    ["an export goes away", { file, from: 'export { branchFor } from "./shared/branch.ts";\n', to: "" }, /branchFor/],
  ] as const) {
    it(`is one-way when ${what} in testing.ts, and names the declaration`, async () => {
      const result = await verdictFor([file], edit);
      assert.equal(result?.door, "one-way");
      assert.match(result.reason, /changes the published surface: /);
      assert.match(result.reason, name);
    });
  }

  for (const [what, edit] of [
    ["an internal switch is added to the fake host", { file: host, from: "  failPrReads = false;", to: "  failPrReads = false;\n  failEverything = false;" }],
    ["an internal member of the fake host changes", { file: host, from: "  approve(number: number, by: PrActor = person(\"a-reviewer\")): void {", to: "  approve(number: number, by: PrActor): void {" }],
    ["an internal field of a record changes", { file: host, from: "  reviewTimes: string[];", to: "  reviewTimes: string[];\n  milestone?: string;" }],
    ["an internal option of the harness is added", { file: harness, from: "  readonly runId?: string;", to: "  readonly runId?: string;\n  readonly extra?: string;" }],
    ["the reviewer's raw reply gains an optional field", { file: "pr-review/review-output.ts", from: "  standards: z.array(StandardsFinding),", to: "  standards: z.array(StandardsFinding),\n  extra: z.string().optional()," }],
    ["only a comment in testing.ts changes", { file, from: "/** Runs the spec Flow on one issue. */", to: "/** Runs the spec Flow. */" }],
    ["a function that testing.ts doesn't export changes", { file, from: "function numberInRun(host: InternalFakeHost, builder: string,", to: "function numberInRun(host: InternalFakeHost, builder: string | undefined," }],
  ] as const) {
    it(`stays two-way when ${what}`, async () => {
      assert.equal(await verdictFor([edit.file], edit), undefined);
    });
  }
});

describe("a change to a path that any edit changes", () => {
  it("is one-way for a role prompt, and names the path", async () => {
    const result = await publishedSurface({ base: reader(), head: reader(), paths: ["prompts/implementer.md"] });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /prompts\/implementer\.md/);
  });

  it("is one-way for a Skill, and names the path", async () => {
    const result = await publishedSurface({ base: reader(), head: reader(), paths: ["skills/write-spec/SKILL.md"] });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /skills\/write-spec\/SKILL\.md/);
  });

  it("is one-way for the plugin marketplace, and names the path", async () => {
    const result = await publishedSurface({ base: reader(), head: reader(), paths: [".claude-plugin/marketplace.json"] });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /\.claude-plugin\/marketplace\.json/);
  });
});

describe("a change to a declaration that shares its name with another", () => {
  it("is one-way when only an earlier overload changes", async () => {
    const file = "spec/spec-output.ts";
    const from = "export function sectionOf(spec: string, heading: string): string | undefined {";
    const overloads = (first: string): Edit => ({ file, from, to: `${first}\nexport function sectionOf(spec: string, heading: string): string | undefined;\n${from}` });
    const base = reader([overloads('export function sectionOf(spec: string, heading: "Files"): string | undefined;')]);
    const head = reader([overloads('export function sectionOf(spec: string, heading: "Paths"): string | undefined;')]);
    const result = await publishedSurface({ base, head, paths: [file] });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /published surface: sectionOf/);
  });
});

describe("a change that no user can see", () => {
  it("leaves a comment added to shared/config.ts two-way", async () => {
    const file = "shared/config.ts";
    assert.equal(await verdictFor([file], { file, from: "export interface RepoConfig {", to: "/** A comment that no user can see. */\nexport interface RepoConfig {" }), undefined);
  });

  it("leaves a refactor of a private function in cli.ts two-way", async () => {
    const file = "cli.ts";
    assert.equal(await verdictFor([file], { file, from: "const toNumber = (value: string): number => Number(value);", to: "function toNumber(value: string): number {\n  return Number(value);\n}" }), undefined);
  });

  it("leaves a new optional parameter on specProblems two-way", async () => {
    const file = "spec/spec-output.ts";
    assert.equal(await verdictFor([file], { file, from: "base: RevisionReader, stories?: StoryCheck): Promise<string[]> {", to: "base: RevisionReader, stories?: StoryCheck, extra?: string): Promise<string[]> {" }), undefined);
  });
});

describe("a check that fails", () => {
  it("counts head code that doesn't compile as one-way, and says the check failed", async () => {
    const file = "shared/config.ts";
    const result = await verdictFor([file], { file, from: "export interface RepoConfig {", to: "export interface RepoConfig {\n  readonly broken: DoesNotExist;" });
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /check failed/);
  });

  it("never writes a pull request's file into the job's dependencies, and counts the change as one-way", async () => {
    const planted = "node_modules/published-surface-test/index.ts";
    const target = `${ROOT}${planted}`;
    const files = reader([{ file: "shared/config.ts", from: "export interface RepoConfig {", to: `export * from ${JSON.stringify(`../${planted}`)};\nexport interface RepoConfig {` }]);
    const head: RevisionReader = { ...files, readFile: async (path) => (path === planted ? "export const planted = true;" : files.readFile(path)) };
    try {
      const result = await publishedSurface({ base: reader(), head, paths: ["shared/config.ts"] });
      assert.equal(existsSync(target), false);
      assert.equal(result?.door, "one-way");
      assert.match(result.reason, /check failed/);
    } finally {
      rmSync(`${ROOT}node_modules/published-surface-test`, { recursive: true, force: true });
    }
  });

  it("lets a head reader that throws reject, so ruleReasons in pr-review/door.ts counts it as one-way", async () => {
    const head: RevisionReader = {
      async readFile() {
        throw new Error("the revision is gone");
      },
      async list() {
        return [];
      },
    };
    await assert.rejects(async () => publishedSurface({ base: reader(), head, paths: ["shared/config.ts"] }), /the revision is gone/);
  });
});

describe("the published surface as the prompt texts name it", () => {
  it("names every entry of the single list in both texts", () => {
    assert.equal(surfaceLabels().length, PUBLISHED_SURFACE.length);
    for (const label of surfaceLabels()) {
      assert.ok(config.promptContext.door.includes(label), `door text names ${label}`);
      assert.ok(config.promptContext.breaking.includes(label), `breaking text names ${label}`);
    }
  });

  it("names Skills and the plugin marketplace in both texts", () => {
    for (const text of [config.promptContext.door, config.promptContext.breaking]) {
      assert.match(text, /`skills\/`/);
      assert.match(text, /`\.claude-plugin\/`/);
    }
  });

  it("says that only a removal, a rename, or an incompatible change is breaking", () => {
    assert.match(config.promptContext.breaking, /Only a removal, a rename, or an incompatible change is breaking/);
  });
});
