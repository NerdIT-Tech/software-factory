import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { describe, it } from "node:test";
import { placeholdersIn } from "../shared/prompt.ts";
import { STORY_TEMPLATE } from "./stories.ts";
import { DEFAULT_TEMPLATE, loadTemplate, TEMPLATE_ARGS, templatePath } from "./spec-template.ts";

describe("the spec templates", () => {
  // The Story template has its own shape, which the test below checks.
  const names = readdirSync(dirname(templatePath(DEFAULT_TEMPLATE)))
    .map((file) => file.replace(/\.md$/, ""))
    .filter((name) => name !== STORY_TEMPLATE);

  it("include the default template", () => {
    assert.ok(names.includes(DEFAULT_TEMPLATE));
  });

  for (const name of names) {
    it(`${name} uses only the template placeholders`, () => {
      const used = placeholdersIn(readFileSync(templatePath(name), "utf8"));
      assert.deepEqual(used.filter((key) => !(TEMPLATE_ARGS as readonly string[]).includes(key)), []);
    });

    // Scripts read Files and Acceptance criteria; the implementer's prompt reads Testing decisions.
    it(`${name} requires the sections that scripts and the implementer read`, () => {
      const { required } = loadTemplate(name, { FINAL_CRITERIA: "- [ ] x", BREAKING: "x" });
      for (const heading of ["Files", "Acceptance criteria", "Testing decisions"]) {
        assert.ok(required.includes(heading), `missing ${heading}`);
      }
    });

    it(`${name} lists Depends on as an optional section after Files`, () => {
      const text = readFileSync(templatePath(name), "utf8");
      const { required } = loadTemplate(name, { FINAL_CRITERIA: "- [ ] x", BREAKING: "x" });
      assert.ok(!required.includes("Depends on"));
      assert.ok(text.indexOf("### Files") < text.indexOf("### Depends on (optional)"));
      assert.ok(text.indexOf("### Depends on (optional)") < text.indexOf("### Acceptance criteria"));
      assert.doesNotMatch(text, /or depend\s+on it/);
    });
  }
});

describe("the Story template", () => {
  // The second Spec of the Stories split (#70) adds the file.
  const exists = existsSync(templatePath(STORY_TEMPLATE));

  it("defines User story and Acceptance criteria, uses only the FINAL_CRITERIA and BREAKING placeholders, and ends its criteria with the final criteria", { skip: !exists }, () => {
    const text = readFileSync(templatePath(STORY_TEMPLATE), "utf8");
    const { required } = loadTemplate(STORY_TEMPLATE, { FINAL_CRITERIA: "- [ ] x", BREAKING: "x" });
    for (const heading of ["User story", "Acceptance criteria"]) {
      assert.ok(required.includes(heading), `missing ${heading}`);
    }
    assert.deepEqual(placeholdersIn(text).filter((key) => !["FINAL_CRITERIA", "BREAKING"].includes(key)), []);
    const criteria = text.slice(text.indexOf("### Acceptance criteria"));
    const next = criteria.slice("### Acceptance criteria".length).search(/^###\s/m);
    const section = (next === -1 ? criteria : criteria.slice(0, next + "### Acceptance criteria".length)).trimEnd();
    assert.ok(section.endsWith("{{FINAL_CRITERIA}}"), "the Acceptance criteria section must end with {{FINAL_CRITERIA}}");
  });
});
