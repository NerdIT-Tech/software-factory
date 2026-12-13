import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { definitionsFor } from "./ensure-labels.ts";
import { LABELS, isScopeLabel, scopeLabel } from "./labels.ts";
import { stageOf } from "./lifecycle.ts";

describe("the scope label", () => {
  it("spells the label as `scope: ` followed by the scope", () => {
    assert.equal(scopeLabel("widget"), "scope: widget");
  });

  it("recognizes a scope label and no other label", () => {
    assert.equal(isScopeLabel("scope: widget"), true);
    for (const name of [LABELS.spec, LABELS.doorOneWay, "scope:widget"]) {
      assert.equal(isScopeLabel(name), false, name);
    }
  });

  it("has a definition with a color and a description", () => {
    const definitions = definitionsFor(["scope: widget"]);
    assert.equal(definitions.length, 1);
    assert.equal(definitions[0]?.name, "scope: widget");
    assert.ok(definitions[0]?.color);
    assert.ok(definitions[0]?.description);
  });

  it("doesn't change the Stage of an issue", () => {
    for (const status of [LABELS.spec, LABELS.candidate]) {
      assert.equal(stageOf([status, scopeLabel("widget")]), stageOf([status]), status);
    }
  });
});
