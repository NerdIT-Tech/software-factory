import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadMessages } from "./messages.ts";

/** Writes `catalog` as the text of a catalog file and loads it. */
function load(catalog: string) {
  const file = join(mkdtempSync(join(tmpdir(), "messages-")), "messages.json");
  writeFileSync(file, catalog);
  return loadMessages(file);
}

const CATALOG = JSON.stringify({ plain: "Nothing to fill.", greeting: "Hello, {name}. You have {count} issues." });

describe("loadMessages", () => {
  it("fills each named placeholder", () => {
    assert.equal(load(CATALOG)("greeting", { name: "Ada", count: 2 }), "Hello, Ada. You have 2 issues.");
  });

  it("returns an entry with no placeholder as written", () => {
    assert.equal(load(CATALOG)("plain"), "Nothing to fill.");
  });

  it("keeps a placeholder-shaped value as written", () => {
    assert.equal(load(CATALOG)("greeting", { name: "{count}", count: 2 }), "Hello, {count}. You have 2 issues.");
  });

  it("fails with the key when the key is missing", () => {
    assert.throws(() => load(CATALOG)("absent"), /"absent"/);
  });

  it("fails with the key when a placeholder has no value", () => {
    assert.throws(() => load(CATALOG)("greeting", { name: "Ada" }), /"greeting".*count/);
  });

  it("fails with the key when a value has no placeholder", () => {
    assert.throws(() => load(CATALOG)("plain", { extra: "x" }), /"plain".*extra/);
  });

  it("fails when the catalog has the wrong shape", () => {
    assert.throws(() => load(JSON.stringify({ key: 1 })), /messages/);
    assert.throws(() => load(JSON.stringify(["text"])), /messages/);
  });
});
