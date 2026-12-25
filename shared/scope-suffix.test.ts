import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stripScopeSuffixes } from "./scope-suffix.ts";

const known = (scope: string): boolean => scope === "spec" || scope === "cli";

describe("stripping scope suffixes from a title", () => {
  it("removes one known suffix", () => {
    assert.deepEqual(stripScopeSuffixes("Fix the title (spec)", known), { title: "Fix the title", lastScope: "spec" });
  });

  it("removes stacked known suffixes", () => {
    assert.deepEqual(stripScopeSuffixes("Fix the title (spec) (cli)", known), { title: "Fix the title", lastScope: "cli" });
  });

  it("stops at the first suffix from the end that isn't known", () => {
    assert.deepEqual(stripScopeSuffixes("Fix the title (spec) (other) (cli)", known), { title: "Fix the title (spec) (other)", lastScope: "cli" });
    assert.deepEqual(stripScopeSuffixes("Fix the title (spec) (other)", known), { title: "Fix the title (spec) (other)", lastScope: undefined });
  });

  it("leaves a title with no suffix as it is", () => {
    assert.deepEqual(stripScopeSuffixes("Fix the title", known), { title: "Fix the title", lastScope: undefined });
  });

  it("reports the scope of the suffix nearest the end of the title", () => {
    assert.equal(stripScopeSuffixes("Fix the title (cli) (spec)", known).lastScope, "spec");
  });
});
