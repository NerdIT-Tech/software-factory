import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forAll, type Random } from "../test/generate.ts";
import { tierOf } from "./protected.ts";

/** Returns an entry that matches the path: the path itself, a directory above it, or a wildcard form. */
function entryFor(random: Random, segments: readonly string[]): string {
  const directory = segments.slice(0, random.integer(1, segments.length - 1)).join("/");
  return random.pick([segments.join("/"), `${directory}/`, `${directory}/**`, `**/${segments.at(-1) ?? ""}`, [...segments.slice(0, -1), "*"].join("/")]);
}

describe("tierOf", () => {
  it("keeps a workflow file with a newline in its name in the never-edit tier", () => {
    assert.equal(tierOf(".github/workflows/a\nb.yml", { neverEdit: [], humanReview: [] }), "never-edit");
  });

  it("keeps a workflow file in the never-edit tier when the Repository config lists it only under humanReview", () => {
    const path = ".github/workflows/ci.yml";
    assert.equal(tierOf(path, { neverEdit: [], humanReview: [path, ".github/"] }), "never-edit");
  });

  it("puts a path that matches no entry in the open tier", () => {
    assert.equal(tierOf("docs-old/a.md", { neverEdit: ["docs/"], humanReview: ["docs/"] }), "open");
  });

  it("puts a path with both a never-edit match and a human-review match in the never-edit tier", () => {
    forAll(
      211,
      (random) => {
        const segments = random.segments(2, 6);
        return { path: segments.join("/"), neverEdit: [entryFor(random, segments)], humanReview: [entryFor(random, segments)] };
      },
      ({ path, neverEdit, humanReview }) => {
        // Without the never-edit entry, the path is in the human-review tier, so both entries match.
        assert.equal(tierOf(path, { neverEdit: [], humanReview }), "human-review");
        assert.equal(tierOf(path, { neverEdit, humanReview }), "never-edit");
      },
    );
  });
});
