// Holds the base's Skills and its marketplace file to R-FACTORY-006.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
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

describe("the write-spec Skill's state-changing requirements (R-FACTORY-006)", () => {
  const skill = join(SKILLS, "write-spec");
  const reference = join(skill, "references", "state-changing.md");
  const text = existsSync(reference) ? readFileSync(reference, "utf8") : "";

  it("routes to the state-changing reference from SKILL.md", () => {
    assert.match(readFileSync(join(skill, "SKILL.md"), "utf8"), /\]\(references\/state-changing\.md\)/);
  });

  it("names the three requirements", () => {
    assert.match(text, /^## .*step order.*stays behind/im);
    assert.match(text, /^## .*rerun is safe/im);
    assert.match(text, /^## .*decoy/im);
  });

  it("holds a sample excerpt with Implementation decisions and a Testing decisions part that names a decoy", () => {
    const sample = /^## Sample excerpt\n([\s\S]*)$/im.exec(text)?.[1] ?? "";
    assert.match(sample, /^### Implementation decisions$/m);
    const testing = /^### Testing decisions\n([\s\S]*?)(?=^### |$(?![\s\S]))/m.exec(sample)?.[1] ?? "";
    assert.match(testing, /decoy/i);
  });
});

describe("the ts-* pack (R-FACTORY-006)", () => {
  const checker = join(SKILLS, "ts-best-practices", "references", "check_pack.py");
  // Locally the test skips without Python. In CI a missing Python fails it, so the check never goes unrun.
  const python = spawnSync("python3", ["--version"]);

  it("gives each rule one home that the ledger names", { skip: process.env["CI"] === undefined && python.status !== 0 }, () => {
    // The check reads a directory that holds only the pack, so copy the pack's Skills.
    const pack = mkdtempSync(join(tmpdir(), "ts-pack-"));
    try {
      for (const name of readdirSync(SKILLS).filter((entry) => entry.startsWith("ts-"))) cpSync(join(SKILLS, name), join(pack, name), { recursive: true });
      const result = spawnSync("python3", ["-I", checker, pack], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stdout + result.stderr);
    } finally {
      rmSync(pack, { recursive: true, force: true });
    }
  });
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
