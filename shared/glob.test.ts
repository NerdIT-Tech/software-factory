import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forAll } from "../test/generate.ts";
import { matchesGlob } from "./glob.ts";

interface Example {
  readonly entry: string;
  readonly matches: readonly string[];
  readonly rejects: readonly string[];
}

const EXAMPLES: Readonly<Record<string, readonly Example[]>> = {
  "an exact path": [
    { entry: "RULES.md", matches: ["RULES.md"], rejects: ["RULESxmd", "docs/RULES.md", "RULES.md\n", "RULES.md/a"] },
    { entry: "a (1)+[b].md", matches: ["a (1)+[b].md"], rejects: ["a 1+b.md"] },
  ],
  "*": [
    { entry: "pkg/*/VERSION", matches: ["pkg/a/VERSION", "pkg/two words/VERSION", "pkg/日本/VERSION", "pkg/a\nb/VERSION"], rejects: ["pkg/VERSION", "pkg/a/b/VERSION"] },
    { entry: "docs/*.md", matches: ["docs/a.md", "docs/.md"], rejects: ["docs/a.txt", "docs/a/b.md"] },
  ],
  "**": [
    { entry: "docs/**", matches: ["docs/a.md", "docs/a/b/c.md", "docs/two words.md", "docs/café.md", "docs/a\nb/c\nd.md"], rejects: ["docs", "docs-old/a.md", "src/docs/a.md"] },
    { entry: "**/a.md", matches: ["a.md", "docs/a.md", "docs/x\ny/a.md"], rejects: ["docs/ba.md", "a.md/b"] },
  ],
  "**/ in the middle": [
    {
      entry: "docs/**/a.md",
      // In order: zero, one, and several segments in place of the wildcard.
      matches: ["docs/a.md", "docs/x/a.md", "docs/x/y/z/a.md", "docs/two words/é/x\ny/a.md"],
      rejects: ["docsa.md", "docs/ba.md", "docs/x/ba.md", "docs/x/y/b.md", "x/docs/a.md"],
    },
  ],
  "?": [{ entry: "docs/a?.md", matches: ["docs/ab.md", "docs/a .md", "docs/aé.md", "docs/a\n.md"], rejects: ["docs/a.md", "docs/abc.md", "docs/a/.md"] }],
  "a directory": [{ entry: "docs/", matches: ["docs/a.md", "docs/a/b.md", "docs/a\nb.md"], rejects: ["docs", "docs-old/a.md", "src/docs/a.md"] }],
  "a space, a Unicode character, or a newline in the entry": [
    { entry: "two words/", matches: ["two words/a.md"], rejects: ["twowords/a.md"] },
    { entry: "café/*.md", matches: ["café/a.md"], rejects: ["cafe/a.md"] },
    { entry: "a\nb/**", matches: ["a\nb/c.md"], rejects: ["a b/c.md", "ab/c.md"] },
  ],
};

describe("matchesGlob", () => {
  for (const [kind, examples] of Object.entries(EXAMPLES)) {
    describe(kind, () => {
      for (const { entry, matches, rejects } of examples) {
        for (const path of matches) {
          it(`${JSON.stringify(entry)} matches ${JSON.stringify(path)}`, () => {
            assert.equal(matchesGlob(path, entry), true);
          });
        }
        for (const path of rejects) {
          it(`${JSON.stringify(entry)} doesn't match ${JSON.stringify(path)}`, () => {
            assert.equal(matchesGlob(path, entry), false);
          });
        }
      }
    });
  }

  it("matches a directory pattern with a path at any depth below the directory", () => {
    forAll(
      245,
      (random) => {
        const directory = random.segments(1, 3).join("/");
        const below = random.segments(1, 6);
        const withNewline = [...below.slice(0, -1), `${random.segment()}\n${random.segment()}`];
        return { entry: `${directory}/`, paths: [below, withNewline].map((segments) => `${directory}/${segments.join("/")}`) };
      },
      ({ entry, paths }) => {
        for (const path of paths) assert.equal(matchesGlob(path, entry), true, `${JSON.stringify(path)} doesn't match`);
      },
    );
  });
});
