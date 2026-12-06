// This repository's config for its own factory base, tested directly: the
// scope rule and the door rule are the only logic in it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RevisionReader } from "../contract.ts";
import { config } from "./config.ts";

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

  it("refuses a change that spans several areas", () => {
    assert.ok("error" in config.prScope(["spec/index.ts", "shared/gh.ts"]));
  });
});

describe("the published-surface door rule", () => {
  const verdict = (paths: string[]) => Promise.resolve(config.doorRules[0]?.({ base: empty, head: empty, paths }));

  it("makes a change to an entry point one-way", async () => {
    assert.equal((await verdict(["contract.ts"]))?.door, "one-way");
  });

  it("leaves an internal change alone", async () => {
    assert.equal(await verdict(["shared/gh.ts"]), undefined);
  });
});
