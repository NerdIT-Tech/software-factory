// Binds the base's CODEOWNERS sync check to this repository: .github/CODEOWNERS
// must give each human-review path in repo/config.ts its own rule, owned by the
// maintainer, and must have no rule that the human-review tier doesn't list.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { ownerRules, ownershipDrift } from "../shared/codeowners.ts";
import { MAINTAINER, config } from "./config.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const source = readFileSync(join(root, ".github", "CODEOWNERS"), "utf8");

describe("the repository's CODEOWNERS file", () => {
  it("has exactly one rule per human-review path", () => {
    assert.deepEqual(ownershipDrift(source, config.tiers.humanReview), { unowned: [], orphaned: [] });
  });

  it("names the maintainer as an owner of every rule", () => {
    const without = ownerRules(source).filter((rule) => !rule.owners.includes(MAINTAINER));
    assert.deepEqual(without, []);
  });
});
