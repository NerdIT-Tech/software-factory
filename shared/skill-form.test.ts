import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { skillFormProblems } from "./skill-form.ts";

const GOOD = ["---", "name: sample", "description: Does one thing.", "---", "", "# Sample", "", "Read [the rules](references/rules.md).", "", "## Check", "", "The tests pass.", ""].join("\n");

let root: string;
let skill: string;

function write(path: string, text: string): void {
  mkdirSync(join(skill, path, ".."), { recursive: true });
  writeFileSync(join(skill, path), text);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "skill-form-"));
  skill = join(root, "sample");
  write("SKILL.md", GOOD);
  write("references/rules.md", "# Rules\n");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("skillFormProblems", () => {
  it("finds nothing wrong with a Skill in ICM form", () => {
    assert.deepEqual(skillFormProblems(skill), []);
  });

  it("reports a SKILL.md longer than 60 lines", () => {
    write("SKILL.md", GOOD + "line\n".repeat(60));
    assert.match(skillFormProblems(skill).join("\n"), /SKILL\.md has \d+ lines, more than 60/);
  });

  it("reports a name that doesn't match the folder", () => {
    write("SKILL.md", GOOD.replace("name: sample", "name: other"));
    assert.match(skillFormProblems(skill).join("\n"), /needs "name: sample"/);
  });

  it("reports a Skill that names no check", () => {
    write("SKILL.md", GOOD.replace("## Check", "## Done"));
    assert.match(skillFormProblems(skill).join("\n"), /needs a "## Check" section/);
  });

  it("reports content outside references/", () => {
    write("mocking.md", "# Mocking\n");
    assert.match(skillFormProblems(skill).join("\n"), /mocking\.md belongs in references\//);
  });

  it("reports a link that doesn't resolve", () => {
    write("references/rules.md", "See [missing](gone.md) and [the web](https://example.com).\n");
    assert.deepEqual(skillFormProblems(skill), ["sample: references/rules.md links to gone.md, which doesn't exist"]);
  });

  it("reports a Skill too large for one step to load", () => {
    write("references/rules.md", "x".repeat(32_001));
    assert.match(skillFormProblems(skill).join("\n"), /more than the 32000 that one step may load/);
  });
});
