// This repository's config for its own factory base, tested directly: the
// scope rule and the door rule are the only logic in it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RevisionReader } from "../contract.ts";
import { AREAS, config, FALLBACK_AREA } from "./config.ts";
import { publishedSurface } from "./published-surface.ts";

const empty: RevisionReader = { readFile: async () => undefined, list: async () => [] };

describe("prScope", () => {
  it("maps one area to its scope", () => {
    assert.deepEqual(config.prScope(["shared/gh.ts", "shared/gh.test.ts"]), { scope: "shared" });
  });

  it("lets docs give way to another area", () => {
    assert.deepEqual(config.prScope(["spec/index.ts", "docs/adrs/0001-layers.md"]), { scope: "spec" });
  });

  it("lets deps give way to another area", () => {
    assert.deepEqual(config.prScope(["shared/workflow-rules.ts", "test/workflows.test.ts"]), { scope: "shared" });
  });

  it("keeps deps when it is the only area", () => {
    assert.deepEqual(config.prScope(["test/workflows.test.ts"]), { scope: "deps" });
  });

  it("lets shared give way to one job group", () => {
    assert.deepEqual(config.prScope(["shared/x.ts", "address-review/jobs.ts"]), { scope: "address" });
  });

  it("keeps shared when only docs and deps join it", () => {
    assert.deepEqual(config.prScope(["shared/x.ts", "test/x.test.ts", "docs/x.md"]), { scope: "shared" });
  });

  it("refuses two job groups, with or without shared", () => {
    const withShared = config.prScope(["shared/x.ts", "spec/jobs.ts", "pr-review/door.ts"]);
    assert.ok("error" in withShared && /review/.test(withShared.error) && /spec/.test(withShared.error));
    assert.ok("error" in config.prScope(["spec/jobs.ts", "pr-review/door.ts"]));
  });

  it("refuses a change that spans several areas", () => {
    assert.ok("error" in config.prScope(["spec/index.ts", "implement/jobs.ts"]));
  });

  it("maps a Skill to the skills scope", () => {
    assert.deepEqual(config.prScope(["skills/write-spec/SKILL.md"]), { scope: "skills" });
  });

  it("maps the plugin marketplace to the skills scope", () => {
    assert.deepEqual(config.prScope([".claude-plugin/marketplace.json"]), { scope: "skills" });
  });

  it("lets deps give way to skills", () => {
    assert.deepEqual(config.prScope(["skills/write-spec/SKILL.md", "test/x.test.ts"]), { scope: "skills" });
  });

  it("refuses a Skill change that joins a job group", () => {
    assert.ok("error" in config.prScope(["skills/write-spec/SKILL.md", "spec/jobs.ts"]));
  });

  it("names the Skills and the plugin marketplace in the prompt context", () => {
    assert.match(config.promptContext.door, /`skills\/`/);
    assert.match(config.promptContext.door, /`\.claude-plugin\/`/);
    assert.match(config.promptContext.specRules, /\bskills\b/);
  });
});

describe("the spec rules", () => {
  const rules = config.promptContext.specRules;
  /** The areas and paths as the prompt states them, read back from the text. */
  const stated = [...rules.matchAll(/`([a-z]+)` \(([^)]+)\)/g)].map(([, scope = "", paths = ""]) => ({ scope, paths: [...paths.matchAll(/`([^`]+)`/g)].map(([, path = ""]) => path) }));
  /** A path that an entry of the table matches. */
  const sample = (entry: string) => (entry.endsWith("/") ? `${entry}x.ts` : entry.replace("*", "x"));
  const pathIn = (scope: string) => sample(AREAS.find((area) => area.scope === scope)?.paths[0] ?? "test/x.test.ts");
  const listed = AREAS.filter((area) => area !== FALLBACK_AREA);
  const ranked = (rank: string) => AREAS.filter((area) => area.rank === rank).map((area) => area.scope);

  it("states every area with its paths", () => {
    assert.deepEqual(stated, listed.map(({ scope, paths }) => ({ scope, paths })));
  });

  for (const { scope, paths } of listed) {
    it(`gives each stated path of ${scope} the scope ${scope}`, () => {
      for (const path of paths) assert.deepEqual(config.prScope([sample(path)]), { scope }, path);
    });
  }

  it("states the fallback area, and gives it the paths that the text names", () => {
    assert.match(rules, new RegExp(`Every other path, such as \`test/\` or \`.factory/\`, belongs to \`${FALLBACK_AREA.scope}\``));
    assert.deepEqual(config.prScope(["test/x.test.ts"]), { scope: FALLBACK_AREA.scope });
    assert.deepEqual(config.prScope([".factory/config.ts"]), { scope: FALLBACK_AREA.scope });
  });

  for (const minor of ranked("minor")) {
    it(`states that ${minor} gives way to any other area, as the check does`, () => {
      assert.ok(rules.includes(`\`${minor}\` gives way to any other area`));
      for (const { scope } of AREAS.filter((area) => area.rank !== "minor")) {
        assert.deepEqual(config.prScope([pathIn(minor), pathIn(scope)]), { scope });
      }
    });
  }

  it("states which minor area wins when only minor areas change, as the check does", () => {
    assert.ok(rules.includes("`docs` gives way to any other area. `deps` gives way to any other area except `docs`."));
    assert.deepEqual(config.prScope([pathIn("docs"), pathIn("deps")]), { scope: "deps" });
  });

  for (const hub of ranked("hub")) {
    it(`states that ${hub} gives way to one other area, as the check does`, () => {
      assert.ok(rules.includes(`\`${hub}\` gives way to one other area`));
      assert.deepEqual(config.prScope([pathIn(hub), pathIn("spec")]), { scope: "spec" });
      assert.ok("error" in config.prScope([pathIn(hub), pathIn("spec"), pathIn("cli")]));
    });
  }

  it("ranks shared as the hub, and docs and deps as minor", () => {
    assert.deepEqual(ranked("hub"), ["shared"]);
    assert.deepEqual(ranked("minor"), ["docs", "deps"]);
  });

  it("gives retrospective/ the scope retrospective, and refuses it with another main area", () => {
    assert.deepEqual(config.prScope(["retrospective/x.ts"]), { scope: "retrospective" });
    assert.deepEqual(config.prScope(["retrospective/x.ts", "docs/x.md"]), { scope: "retrospective" });
    assert.ok("error" in config.prScope(["retrospective/x.ts", "spec/x.ts"]));
  });

  it("matches a top-level pattern only at the top level", () => {
    assert.deepEqual(config.prScope(["README.md"]), { scope: "docs" });
    assert.deepEqual(config.prScope([".factory/notes.md"]), { scope: "deps" });
    assert.deepEqual(config.prScope([".release-please-config.json"]), { scope: "release" });
  });
});

describe("the published-surface door rule", () => {
  const verdict = (paths: string[]) => Promise.resolve(config.doorRules[0]?.({ base: empty, head: empty, paths }));

  it("makes a change to an entry point one-way", async () => {
    assert.equal((await verdict(["contract.ts"]))?.door, "one-way");
  });

  it("makes a change to a Skill one-way and names the path", async () => {
    const result = await verdict(["skills/write-spec/SKILL.md"]);
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /skills\/write-spec\/SKILL\.md/);
  });

  it("makes a change to the plugin marketplace one-way and names the path", async () => {
    const result = await verdict([".claude-plugin/marketplace.json"]);
    assert.equal(result?.door, "one-way");
    assert.match(result.reason, /\.claude-plugin\/marketplace\.json/);
  });

  it("runs the published-surface rule from the single list", () => {
    assert.deepEqual(config.doorRules, [publishedSurface]);
  });
});
