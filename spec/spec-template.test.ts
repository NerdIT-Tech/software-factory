import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { describe, it } from "node:test";
import { placeholdersIn } from "../shared/prompt.ts";
import { DEFAULT_TEMPLATE, loadTemplate, TEMPLATE_ARGS, templatePath } from "./spec-template.ts";

describe("the spec templates", () => {
  const names = readdirSync(dirname(templatePath(DEFAULT_TEMPLATE))).map((file) => file.replace(/\.md$/, ""));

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
