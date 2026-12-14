import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fixtureConfig } from "../test/fixture-config.ts";
import { PROMPT_ARGS, contractRequiredSkills, loadPrompt, placeholdersIn, promptPath, render, repoValues, requiredSkillsIn, skillsIn, withoutFrontmatter, type PromptName } from "./prompt.ts";
import { BASE_ROOT, parseSkillRef, readMarketplace } from "./skills.ts";

describe("render", () => {
  it("fills each placeholder", () => {
    assert.equal(render("Issue #{{N}} on {{B}}.", { N: "7", B: "agent/issue-7" }), "Issue #7 on agent/issue-7.");
  });

  it("fills a placeholder that appears twice", () => {
    assert.equal(render("{{A}} and {{A}}", { A: "x" }), "x and x");
  });

  it("leaves a placeholder-shaped string inside a value as written", () => {
    assert.equal(render("body: {{BODY}}", { BODY: "see {{BRANCH}}" }), "body: see {{BRANCH}}");
  });

  it("throws when a value is missing", () => {
    assert.throws(() => render("{{A}} {{B}}", { A: "x" }), /needs a value for: B/);
  });

  it("throws when a value has no placeholder", () => {
    assert.throws(() => render("{{A}}", { A: "x", B: "y" }), /no placeholder for: B/);
  });

  it("ignores text that only looks like a placeholder", () => {
    assert.equal(render("{{lower}} {x} {{ SPACED }}", {}), "{{lower}} {x} {{ SPACED }}");
  });
});

describe("placeholdersIn", () => {
  it("lists each name once, in order", () => {
    assert.deepEqual(placeholdersIn("{{B}} {{A}} {{B}}"), ["B", "A"]);
  });
});


describe("skillsIn", () => {
  it("lists the Skills in a Role contract's frontmatter", () => {
    assert.deepEqual(skillsIn("---\nskills:\n  - a:x\n  - b:y\n---\n\n# Contract\n"), ["a:x", "b:y"]);
  });

  it("finds none in a contract without frontmatter", () => {
    assert.deepEqual(skillsIn("# Contract\n\n  - a:x\n"), []);
  });
});

describe("requiredSkillsIn", () => {
  it("lists the Skills that a Role contract requires, apart from the ones it only grants", () => {
    assert.deepEqual(requiredSkillsIn("---\nskills:\n  - a:x\n  - b:y\nrequires:\n  - b:y\n---\n\n# Contract\n"), ["b:y"]);
  });
});

describe("withoutFrontmatter", () => {
  it("drops the frontmatter, which the agent never reads", () => {
    assert.equal(withoutFrontmatter("---\nskills:\n  - a:x\n---\n\n# Contract\n"), "# Contract\n");
  });
});

describe("the prompt files", () => {
  const plugins = new Set(readMarketplace().plugins.map((plugin) => plugin.name));
  for (const name of Object.keys(PROMPT_ARGS) as PromptName[]) {
    const text = readFileSync(promptPath(name), "utf8");

    it(`${name} uses exactly its declared placeholders`, () => {
      assert.deepEqual([...placeholdersIn(text)].sort(), [...PROMPT_ARGS[name]].sort());
    });

    it(`${name} runs unattended: it never asks the user`, () => {
      assert.doesNotMatch(text, /disable-model-invocation|ask the user|check with the user/i);
    });

    it(`${name} names in its text only the Skills in its frontmatter (R-FACTORY-006)`, () => {
      const named = [...withoutFrontmatter(text).matchAll(/`([a-z0-9-]+:[a-z0-9-]+)`/g)].map((match) => match[1]).filter((ref) => ref !== undefined && plugins.has(ref.split(":")[0] ?? ""));
      assert.deepEqual([...new Set(named)].sort(), [...skillsIn(text)].sort());
    });

    it(`${name} has the Role contract form once it names Skills (R-FACTORY-006)`, { skip: skillsIn(text).length === 0 }, () => {
      const headings = [...text.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
      assert.deepEqual(headings, ["Inputs", "Process", "Outputs", "Check"]);
    });

    it(`${name} names only Skills that the marketplace can supply (R-FACTORY-006)`, () => {
      for (const ref of skillsIn(text)) {
        const { plugin, skill } = parseSkillRef(ref);
        assert.ok(plugins.has(plugin), `${ref}: the marketplace lists no plugin "${plugin}"`);
        if (plugin === "software-factory") assert.ok(existsSync(join(BASE_ROOT, "skills", skill, "SKILL.md")), `${ref}: the base has no such Skill`);
      }
    });

    it(`${name} requires only Skills that it grants (R-FACTORY-006)`, () => {
      for (const ref of requiredSkillsIn(text)) assert.ok(skillsIn(text).includes(ref), `${ref} is required but not granted`);
    });
  }

  it("the implementer requires the Skills that its Process always loads, and not the one it loads only when needed", () => {
    assert.deepEqual(contractRequiredSkills("implementer"), ["mattpocock-skills:tdd", "software-factory:writing-standard"]);
  });
});

describe("the specifier prompt, built with the fixture config", () => {
  const built = loadPrompt("specifier", { ISSUE_NUMBER: "7", INPUT_DIR: "/in", ...repoValues(fixtureConfig) });

  it("holds the filled Story template", () => {
    assert.match(built, /### User story/);
    assert.match(built, /### Acceptance criteria/);
    assert.ok(built.includes("- [ ] `make check` passes."), "the final criteria are filled");
  });

  it("has no placeholder left", () => {
    assert.doesNotMatch(built, /\{\{/);
  });
});
