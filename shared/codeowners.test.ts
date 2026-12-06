import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ownershipDrift } from "./codeowners.ts";

describe("ownershipDrift", () => {
  it("finds no drift when each human-review entry has its own anchored rule", () => {
    const source = "# Owners\n/config/ @a\n/RULES.md @a @b # trailing\n\n/src/*/version.txt @a\n";
    assert.deepEqual(ownershipDrift(source, ["config/", "RULES.md", "src/*/version.txt"]), { unowned: [], orphaned: [] });
  });

  it("reports a human-review entry that has no rule", () => {
    assert.deepEqual(ownershipDrift("/config/ @a\n", ["config/", "RULES.md"]), { unowned: ["RULES.md"], orphaned: [] });
  });

  it("reports a rule that matches no human-review entry", () => {
    assert.deepEqual(ownershipDrift("/config/ @a\n/extra/ @a\n", ["config/"]), { unowned: [], orphaned: ["/extra/"] });
  });

  it("doesn't count a rule without an owner", () => {
    assert.deepEqual(ownershipDrift("/config/\n", ["config/"]), { unowned: ["config/"], orphaned: [] });
  });

  it("doesn't count an unanchored rule, which matches the name at any depth", () => {
    assert.deepEqual(ownershipDrift("RULES.md @a\n", ["RULES.md"]), { unowned: ["RULES.md"], orphaned: ["RULES.md"] });
  });

  it("requires the trailing slash exactly as the entry spells it", () => {
    assert.deepEqual(ownershipDrift("/config @a\n/RULES.md/ @a\n", ["config/", "RULES.md"]), {
      unowned: ["config/", "RULES.md"],
      orphaned: ["/config", "/RULES.md/"],
    });
  });

  it("ignores the fallback rule", () => {
    assert.deepEqual(ownershipDrift("* @a\n/config/ @a\n", ["config/"]), { unowned: [], orphaned: [] });
  });
});
