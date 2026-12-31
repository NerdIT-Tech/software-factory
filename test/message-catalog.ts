// The checks that every message catalog shares.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

/** Returns the first argument of each `name` call in `source`, up to its top-level comma or closing parenthesis. */
function firstArguments(source: string, name: string): string[] {
  return [...source.matchAll(new RegExp(`${name}\\(`, "g"))].map((call) => {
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
}

/**
 * Checks that `group`'s `messages.json` and its code agree on the keys. The code asks for a key with a
 * dotted string literal in the first argument of a `name` call. Returns the catalog's entries.
 */
export function checkCatalog(group: string, name: string): [key: string, text: string][] {
  const directory = fileURLToPath(new URL(`../${group}/`, import.meta.url));
  const entries = Object.entries(JSON.parse(readFileSync(join(directory, "messages.json"), "utf8")) as Record<string, string>);
  const catalog = entries.map(([key]) => key);
  const asked = readdirSync(directory)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .flatMap((file) => firstArguments(readFileSync(join(directory, file), "utf8"), name))
    .flatMap((argument) => [...argument.matchAll(/"([A-Za-z]+(?:\.[A-Za-z]+)+)"/g)].map((literal) => literal[1] ?? ""));

  it("holds no key that the code doesn't use", () => {
    assert.deepEqual(
      catalog.filter((key) => !asked.includes(key)),
      [],
    );
  });

  it("lacks no key that the code asks for", () => {
    assert.deepEqual(
      asked.filter((key) => !catalog.includes(key)),
      [],
    );
  });

  return entries;
}
