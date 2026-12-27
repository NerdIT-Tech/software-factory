// Loads a job group's message catalog and fills its placeholders.
//
// A catalog is a flat JSON file. A key maps to a string, and a string may hold
// `{name}` placeholders. A choice between two wordings is two keys, and the
// code picks the key, so the catalog holds text and no logic.
//
// Rendering runs in one pass, so a placeholder-shaped string inside a value
// stays as written. A missing key, a placeholder with no value, or a value with
// no placeholder throws an error that names the key, so a bad edit fails loudly
// and never posts broken text.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9]*)\}/g;

const CATALOG = z.record(z.string(), z.string());

/** Renders the entry `key` with `values`. */
export type Message = (key: string, values?: Readonly<Record<string, string | number>>) => string;

/** Reads the catalog at `file` and returns the function that renders its entries. Throws when the file has the wrong shape. */
export function loadMessages(file: string): Message {
  const parsed = CATALOG.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) {
    throw new Error(`messages catalog ${file} must map each key to a string: ${parsed.error.message}`);
  }
  const catalog = parsed.data;
  return (key, values = {}) => {
    const template = catalog[key];
    if (template === undefined) {
      throw new Error(`message "${key}" is not in the catalog ${file}`);
    }
    const needed = new Set([...template.matchAll(PLACEHOLDER)].map((match) => match[1] ?? ""));
    const missing = [...needed].filter((name) => values[name] === undefined);
    if (missing.length > 0) {
      throw new Error(`message "${key}" needs a value for: ${missing.join(", ")}`);
    }
    const extra = Object.keys(values).filter((name) => !needed.has(name));
    if (extra.length > 0) {
      throw new Error(`message "${key}" has no placeholder for: ${extra.join(", ")}`);
    }
    return template.replace(PLACEHOLDER, (_whole, name: string) => String(values[name]));
  };
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Renders the entries of `spec/messages.json`, the text that the spec job posts. The file loads on first use. */
export const specMessage: Message = (() => {
  let message: Message | undefined;
  return (key, values) => (message ??= loadMessages(join(ROOT, "spec", "messages.json")))(key, values);
})();
