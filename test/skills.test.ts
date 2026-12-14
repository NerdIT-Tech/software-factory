// Holds the base's Skills and its marketplace file to R-FACTORY-006.

import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { skillFormProblems } from "../shared/skill-form.ts";
import { BASE_ROOT, readMarketplace } from "../shared/skills.ts";

const SKILLS = join(BASE_ROOT, "skills");

describe("the base's Skills (R-FACTORY-006)", () => {
  const names = existsSync(SKILLS) ? readdirSync(SKILLS) : [];
  for (const name of names) {
    it(`${name} is in ICM form`, () => {
      assert.deepEqual(skillFormProblems(join(SKILLS, name)), []);
    });
  }
});

describe("the marketplace file (R-FACTORY-006)", () => {
  const marketplace = readMarketplace();

  it("lists the base's own plugin from the base itself", () => {
    assert.deepEqual(
      marketplace.plugins.filter((plugin) => plugin.source === "./").map((plugin) => plugin.name),
      ["software-factory"],
    );
  });

  it("records the ICM deviations of every third-party plugin next to its pin", () => {
    for (const plugin of marketplace.plugins) {
      if (plugin.source === "./") continue;
      assert.ok(plugin.icmDeviations !== undefined, `${plugin.name} records no icmDeviations; write {} if its Skills break none`);
    }
  });
});
