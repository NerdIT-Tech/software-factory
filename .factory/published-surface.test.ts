// The published-surface door rule, tested through its public interface: the
// base reader serves this repository's real files, and the head reader serves
// the same files with one edit. The rule compiles declarations, so each case
// that reaches the comparison takes a few seconds.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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
    const result = await verdictFor([file], { file, from: "  readonly defaultBranch: string;", to: "  readonly defaultBranch: number;" });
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
