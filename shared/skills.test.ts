import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { checkoutSkillNames, grantSkills, hashSkillFolder, parseSkillRef, type FetchPinned, type Marketplace } from "./skills.ts";

const SHA = "49dd158d1076134a641b33efb035946536778336";

const MARKETPLACE: Marketplace = {
  name: "factory",
  plugins: [
    { name: "base", source: "./" },
    { name: "upstream", source: { source: "url", url: "https://example.com/skills.git", sha: SHA } },
  ],
};

let root: string;

function file(path: string, text = "x\n"): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

/** Writes an upstream plugin whose manifest lists a nested Skill, and records each fetch. */
function fakeFetch(fetched: string[]): FetchPinned {
  return async (url, sha, destination) => {
    fetched.push(`${url}@${sha}`);
    file(join(destination, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "upstream", skills: ["./skills/engineering/tdd", "./skills/misc/grilling"] }));
    file(join(destination, "skills", "engineering", "tdd", "SKILL.md"), "# tdd\n");
    file(join(destination, "skills", "engineering", "tdd", "tests.md"));
    file(join(destination, "skills", "misc", "grilling", "SKILL.md"), "# grilling\n");
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "skills-"));
  file(join(root, "base", "skills", "writing-standard", "SKILL.md"), "# writing-standard\n");
  file(join(root, "base", "skills", "review-change", "SKILL.md"), "# review-change\n");
  mkdirSync(join(root, "checkout"));
  mkdirSync(join(root, "head"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function grant(skills: readonly string[], fetched: string[] = []) {
  return grantSkills({ skills, runDir: join(root, "run"), checkouts: [join(root, "checkout"), join(root, "head")], marketplace: MARKETPLACE, baseRoot: join(root, "base"), fetch: fakeFetch(fetched) });
}

describe("grantSkills", () => {
  it("copies only the named Skills, one plugin folder per plugin", async () => {
    const grant_ = await grant(["base:writing-standard", "upstream:tdd"]);
    assert.deepEqual(grant_.pluginDirs, [join(root, "run", "plugins", "base"), join(root, "run", "plugins", "upstream")]);
    assert.deepEqual(readdirSync(join(root, "run", "plugins", "base", "skills")), ["writing-standard"]);
    assert.deepEqual(readdirSync(join(root, "run", "plugins", "upstream", "skills")), ["tdd"]);
    assert.ok(existsSync(join(root, "run", "plugins", "upstream", "skills", "tdd", "tests.md")));
  });

  it("names each plugin folder after its plugin, so a Skill keeps the name a person uses locally", async () => {
    await grant(["upstream:tdd"]);
    assert.deepEqual(JSON.parse(readFileSync(join(root, "run", "plugins", "upstream", ".claude-plugin", "plugin.json"), "utf8")), { name: "upstream" });
  });

  it("fetches a third-party plugin at its pinned commit, and the base plugin not at all", async () => {
    const fetched: string[] = [];
    await grant(["base:writing-standard", "upstream:tdd"], fetched);
    assert.deepEqual(fetched, [`https://example.com/skills.git@${SHA}`]);
  });

  it("allows each named Skill", async () => {
    assert.deepEqual((await grant(["base:review-change", "upstream:tdd"])).allow, ["Skill(base:review-change)", "Skill(upstream:tdd)"]);
  });

  it("turns off the Skills that ship with Claude Code, its built-in plugins, and claude.ai's synced Skills", async () => {
    const settings = (await grant([])).settings;
    assert.equal(settings.disableBundledSkills, true);
    assert.deepEqual(settings.enabledPlugins, { "plugin-authoring@builtin": false });
    assert.equal(settings.syncClaudeAiSkills, false);
    assert.equal(settings.syncClaudeAiPlugins, false);
  });

  it("turns off the checkout's own Skills and commands", async () => {
    file(join(root, "checkout", ".claude", "skills", "grill-me", "SKILL.md"));
    file(join(root, "checkout", ".claude", "commands", "ship.md"));
    assert.deepEqual((await grant(["upstream:tdd"])).settings.skillOverrides, { "grill-me": "off", ship: "off" });
  });

  it("turns off the Skills of an added directory, such as the pull request's head", async () => {
    file(join(root, "head", ".claude", "skills", "planted", "SKILL.md"));
    assert.deepEqual((await grant(["upstream:tdd"])).settings.skillOverrides, { planted: "off" });
  });

  it("refuses a plugin that the marketplace doesn't list", async () => {
    await assert.rejects(grant(["stranger:tdd"]), /lists no plugin named "stranger"/);
  });

  it("refuses a Skill that the plugin doesn't have", async () => {
    await assert.rejects(grant(["base:to-spec"]), /plugin "base" has no Skill named "to-spec"/);
  });
});

describe("checkoutSkillNames", () => {
  it("finds Skills in a nested .claude directory and skips dependencies", () => {
    file(join(root, "checkout", "packages", "web", ".claude", "skills", "deploy", "SKILL.md"));
    file(join(root, "checkout", "node_modules", "pkg", ".claude", "skills", "hidden", "SKILL.md"));
    assert.deepEqual(checkoutSkillNames(join(root, "checkout")), ["deploy"]);
  });
});

describe("parseSkillRef", () => {
  it("reads <plugin>:<skill>", () => {
    assert.deepEqual(parseSkillRef("mattpocock-skills:tdd"), { plugin: "mattpocock-skills", skill: "tdd" });
  });

  it("refuses a bare Skill name", () => {
    assert.throws(() => parseSkillRef("tdd"), /named <plugin>:<skill>/);
  });
});

describe("hashSkillFolder", () => {
  const folder = () => join(root, "skill");

  it("gives the same hash to the same content, whatever the order that the files were created in", () => {
    file(join(folder(), "SKILL.md"), "# skill\n");
    file(join(folder(), "nested", "tests.md"), "tests\n");
    const first = hashSkillFolder(folder());
    rmSync(folder(), { recursive: true });
    file(join(folder(), "nested", "tests.md"), "tests\n");
    file(join(folder(), "SKILL.md"), "# skill\n");
    assert.equal(hashSkillFolder(folder()), first);
    assert.match(first, /^sha256:[0-9a-f]{64}$/);
  });

  it("changes when a byte, a file name, or the set of files changes", () => {
    file(join(folder(), "SKILL.md"), "# skill\n");
    const original = hashSkillFolder(folder());

    file(join(folder(), "SKILL.md"), "# skilL\n");
    const changedByte = hashSkillFolder(folder());
    file(join(folder(), "SKILL.md"), "# skill\n");
    assert.equal(hashSkillFolder(folder()), original);

    renameSync(join(folder(), "SKILL.md"), join(folder(), "OTHER.md"));
    const renamed = hashSkillFolder(folder());
    renameSync(join(folder(), "OTHER.md"), join(folder(), "SKILL.md"));

    file(join(folder(), "extra.md"), "");
    const added = hashSkillFolder(folder());

    assert.equal(new Set([original, changedByte, renamed, added]).size, 4);
  });
});
