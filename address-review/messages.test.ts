import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { LABELS } from "../shared/labels.ts";

describe("the address message catalog", () => {
  const directory = dirname(fileURLToPath(import.meta.url));
  const entries = Object.entries(JSON.parse(readFileSync(join(directory, "messages.json"), "utf8")) as Record<string, string>);
  const catalog = entries.map(([key]) => key);
  const sources = readdirSync(directory)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => readFileSync(join(directory, name), "utf8"));
  /** The first argument of each `addressMessage` call, up to its top-level comma or closing parenthesis. */
  const firstArguments = (source: string): string[] =>
    [...source.matchAll(/addressMessage\(/g)].map((call) => {
      let depth = 0;
      const start = call.index + call[0].length;
      for (let at = start; at < source.length; at++) {
        const char = source[at];
        if (char === "(") depth++;
        if (char === ")" && depth-- === 0) return source.slice(start, at);
        if (char === "," && depth === 0) return source.slice(start, at);
      }
      return source.slice(start);
    });
  /** The keys that the address code asks for: each dotted string literal in the first argument of an `addressMessage` call. */
  const asked = sources.flatMap(firstArguments).flatMap((argument) => [...argument.matchAll(/"([A-Za-z]+(?:\.[A-Za-z]+)+)"/g)].map((literal) => literal[1] ?? ""));

  it("holds no key that the address code doesn't use", () => {
    assert.deepEqual(
      catalog.filter((key) => !asked.includes(key)),
      [],
    );
  });

  it("lacks no key that the address code asks for", () => {
    assert.deepEqual(
      asked.filter((key) => !catalog.includes(key)),
      [],
    );
  });

  it("holds no door label", () => {
    const labels = Object.values(LABELS);
    assert.deepEqual(
      entries.filter(([, text]) => labels.some((label) => text.includes(label))).map(([key]) => key),
      [],
    );
  });
});
