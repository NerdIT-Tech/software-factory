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
});
