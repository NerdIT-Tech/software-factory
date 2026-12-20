// Tests the config loader through its public function: each test writes a
// fixture `.factory/config.ts` into a temporary directory and loads it.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { loadConfig } from "./load-config.ts";

const fixtureConfig = JSON.stringify(pathToFileURL(join(import.meta.dirname, "..", "test", "fixture-config.ts")).href);

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "load-config-"));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

/** Writes `.factory/config.ts` under the temporary directory and returns its path. */
const write = (source: string): string => {
  mkdirSync(join(cwd, ".factory"), { recursive: true });
  const path = join(cwd, ".factory", "config.ts");
  writeFileSync(path, source);
  return path;
};

describe("loadConfig", () => {
  it("returns the config that .factory/config.ts exports", async () => {
    write(`export { fixtureConfig as config } from ${fixtureConfig};\n`);
    const config = await loadConfig(cwd);
    assert.equal(typeof config.defaultBranch, "string");
    assert.ok(Array.isArray(config.tiers.humanReview));
  });

  it("names the path it tried when the file is missing", async () => {
    await assert.rejects(loadConfig(cwd), (error: Error) => error.message.includes(join(cwd, ".factory", "config.ts")));
  });

  it("names the path when the file throws on import", async () => {
    const path = write(`throw new Error("boom");\n`);
    await assert.rejects(loadConfig(cwd), (error: Error) => error.message.includes(path) && error.message.includes("boom"));
  });

  it("names the path when the module has no config export", async () => {
    const path = write(`export const other = 1;\n`);
    await assert.rejects(loadConfig(cwd), (error: Error) => error.message.includes(path) && /config/.test(error.message));
  });

  it("names the path and the field when a required field is missing", async () => {
    const path = write(`import { fixtureConfig as full } from ${fixtureConfig};\nconst { tiers, ...rest } = full;\nexport const config = rest;\n`);
    await assert.rejects(loadConfig(cwd), (error: Error) => error.message.includes(path) && error.message.includes("tiers"));
  });

  describe("trust", () => {
    const thresholds = { matchesToRung3: 20, matchesToRung4: 50, maxAgeDays: 90, postMergeWindowDays: 14 };
    /** Loads the fixture re-exported with one trust entry. Each call uses its own directory, because Node caches an imported module by path. */
    const loadWithEntry = (entry: Record<string, unknown>) => {
      const dir = mkdtempSync(join(cwd, "entry-"));
      mkdirSync(join(dir, ".factory"));
      writeFileSync(
        join(dir, ".factory", "config.ts"),
        `import { fixtureConfig } from ${fixtureConfig};\n` +
          `export const config = { ...fixtureConfig, trust: [${JSON.stringify({ thresholds, ...entry })}] };\n`,
      );
      return loadConfig(dir);
    };
    /** Loads the fixture re-exported with `trust` set to a raw value. */
    const loadWithTrust = (trust: unknown) => {
      const dir = mkdtempSync(join(cwd, "raw-"));
      mkdirSync(join(dir, ".factory"));
      writeFileSync(
        join(dir, ".factory", "config.ts"),
        `import { fixtureConfig } from ${fixtureConfig};\nexport const config = { ...fixtureConfig, trust: ${JSON.stringify(trust)} };\n`,
      );
      return loadConfig(dir);
    };
    const merge = { decision: "merge-approval", door: "two-way", tier: "humanReview", rung: 2 };

    it("loads a config with no trust field", async () => {
      write(`export { fixtureConfig as config } from ${fixtureConfig};\n`);
      assert.equal((await loadConfig(cwd)).trust, undefined);
    });

    it("refuses an entry above its ceiling and names the Slice", async () => {
      await assert.rejects(
        loadWithEntry({ ...merge, door: "one-way", rung: 4 }),
        (error: Error) => error.message.includes(".factory/config.ts") && error.message.includes("merge-approval/one-way/humanReview") && error.message.includes("ceiling"),
      );
    });

    for (const [field, below, above] of [
      ["matchesToRung3", 19, 21],
      ["matchesToRung4", 49, 51],
      ["maxAgeDays", 89, 91],
      ["postMergeWindowDays", 13, 15],
    ] as const) {
      it(`refuses ${field} below its floor and accepts it above`, async () => {
        await assert.rejects(
          loadWithEntry({ ...merge, thresholds: { ...thresholds, [field]: below } }),
          (error: Error) => error.message.includes(field) && error.message.includes("merge-approval/two-way/humanReview"),
        );
        await loadWithEntry({ ...merge, thresholds: { ...thresholds, [field]: above } });
      });
    }

    it("refuses two entries for the same Slice", async () => {
      await assert.rejects(
        loadWithTrust([
          { ...merge, thresholds },
          { ...merge, rung: 1, thresholds },
        ]),
        (error: Error) => error.message.includes("merge-approval/two-way/humanReview") && error.message.includes("more than one entry"),
      );
    });

    it("refuses a one-way Slice at Rung 2 and accepts it at Rung 1", async () => {
      await assert.rejects(loadWithEntry({ ...merge, door: "one-way" }), (error: Error) => error.message.includes("merge-approval/one-way/humanReview"));
      await loadWithEntry({ ...merge, door: "one-way", rung: 1 });
    });

    it("refuses a Door classification Slice above Rung 1 with Door one-way", async () => {
      await assert.rejects(
        loadWithEntry({ ...merge, decision: "door-classification", door: "one-way" }),
        (error: Error) => error.message.includes("door-classification/one-way/humanReview"),
      );
    });

    it("accepts a Door classification Slice with Door two-way up to its ceiling", async () => {
      await loadWithEntry({ ...merge, decision: "door-classification", rung: 4 });
    });

    it("names every break in one error", async () => {
      await assert.rejects(
        loadWithEntry({ ...merge, door: "one-way", thresholds: { ...thresholds, matchesToRung3: 1, maxAgeDays: 1 } }),
        (error: Error) => ["ceiling", "matchesToRung3", "maxAgeDays"].every((part) => error.message.includes(part)),
      );
    });

    it("refuses a trust value that is not an array", async () => {
      await assert.rejects(loadWithTrust({}), (error: Error) => error.message.includes(".factory/config.ts") && error.message.includes("not an array"));
    });

    it("refuses an entry with no thresholds with the loader's error, not a TypeError", async () => {
      const { thresholds: _omitted, ...bare } = { thresholds, ...merge };
      await assert.rejects(loadWithTrust([bare]), (error: Error) => !(error instanceof TypeError) && error.message.includes("trust[0]") && error.message.includes("thresholds"));
    });

    it("refuses a Door or decision outside the allowed values", async () => {
      await assert.rejects(loadWithEntry({ ...merge, door: "oneway" }), (error: Error) => error.message.includes("`door`"));
      await assert.rejects(loadWithEntry({ ...merge, decision: "merge" }), (error: Error) => error.message.includes("`decision`"));
    });

    it("refuses a Rung outside 1 to 4", async () => {
      for (const rung of [0, 5, 2.5]) {
        await assert.rejects(loadWithEntry({ ...merge, rung }), (error: Error) => error.message.includes("`rung`"));
      }
    });

    it("refuses a tier that is not in the config's tiers", async () => {
      await assert.rejects(
        loadWithEntry({ ...merge, tier: "humanReveiw" }),
        (error: Error) => error.message.includes("merge-approval/two-way/humanReveiw") && error.message.includes("`tier`"),
      );
    });

    it("refuses a threshold that is not a number", async () => {
      await assert.rejects(loadWithEntry({ ...merge, thresholds: { ...thresholds, maxAgeDays: null } }), (error: Error) => error.message.includes("maxAgeDays"));
    });
  });
});
