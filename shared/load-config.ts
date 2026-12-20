// Loads the repository config from `.factory/config.ts` under a directory.
// cli.ts calls it with the working directory, so the base has no build-time
// link to one repository's config. Every failure names the full path tried.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { RepoConfig } from "./config.ts";
import { trustProblems } from "./trust.ts";

/** The `RepoConfig` fields that every config must have at the top level. */
const REQUIRED_FIELDS = [
  "defaultBranch",
  "tiers",
  "doorRules",
  "scaffold",
  "verifyCommands",
  "prScope",
  "commitTypes",
  "defaultCommitType",
  "priorityLabels",
  "reviewChecks",
  "spec",
  "promptContext",
] as const satisfies readonly (keyof RepoConfig)[];

/** The `RepoConfig` fields that a config can leave out. */
const OPTIONAL_FIELDS = ["trust"] as const satisfies readonly (keyof RepoConfig)[];

/** Fails to compile if `RepoConfig` has a field that neither list names. */
type AssertTrue<T extends true> = T;
type _AllFieldsListed = AssertTrue<
  [Exclude<keyof RepoConfig, (typeof REQUIRED_FIELDS)[number] | (typeof OPTIONAL_FIELDS)[number]>] extends [never] ? true : false
>;

/** Imports `<dir>/.factory/config.ts` and returns its `config` export. Throws an error that names the path when it can't. */
export async function loadConfig(dir: string): Promise<RepoConfig> {
  const path = join(dir, ".factory", "config.ts");
  const fail = (reason: string): Error => new Error(`can't load the repository config from ${path}: ${reason}`);
  if (!existsSync(path)) throw fail("the file doesn't exist");

  let loaded: Record<string, unknown>;
  try {
    loaded = (await import(pathToFileURL(path).href)) as Record<string, unknown>;
  } catch (error) {
    throw fail(`importing it failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  const config = loaded["config"];
  if (typeof config !== "object" || config === null) throw fail("the module has no `config` export");
  const missing = REQUIRED_FIELDS.filter((field) => !(field in config));
  if (missing.length > 0) throw fail(`the config lacks ${missing.map((field) => `\`${field}\``).join(", ")}`);
  const problems = trustProblems((config as RepoConfig).trust ?? [], Object.keys((config as RepoConfig).tiers ?? {}));
  if (problems.length > 0) throw fail(`the \`trust\` entries break the base's limits: ${problems.join("; ")}`);
  return config as RepoConfig;
}
