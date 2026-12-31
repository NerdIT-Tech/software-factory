import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LABELS } from "../shared/labels.ts";
import { checkCatalog } from "../test/message-catalog.ts";

describe("the address message catalog", () => {
  const entries = checkCatalog("address-review", "addressMessage");

  it("holds no door label", () => {
    const labels = Object.values(LABELS);
    assert.deepEqual(
      entries.filter(([, text]) => labels.some((label) => text.includes(label))).map(([key]) => key),
      [],
    );
  });
});
