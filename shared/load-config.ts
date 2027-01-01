// Loads the repository config from `.factory/config.ts` under a directory.
// cli.ts calls it with the working directory, so the base has no build-time
// link to one repository's config. Every failure names the full path tried.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { RepoConfig } from "./config.ts";
import { trustProblems } from "./trust.ts";
import { errorText } from "./error-text.ts";

/** Where the Repository config file lives, relative to the working directory. A literal, so that a change to it shows in the published surface (R-FACTORY-002). */
export const CONFIG_PATH = ".factory/config.ts";

/** Whether a config must have each `RepoConfig` field at the top level. It fails to compile if it leaves out a field of `RepoConfig`. */
const FIELD_PRESENCE = {
  defaultBranch: "required",
  tiers: "required",
  doorRules: "required",
  scaffold: "required",
  verifyCommands: "required",
  prScope: "required",
  commitTypes: "required",
  defaultCommitType: "required",
  priorityLabels: "required",
  reviewChecks: "required",
  spec: "required",
  promptContext: "required",
  trust: "optional",
  prototypeSteps: "optional",
} as const satisfies Record<keyof RepoConfig, "required" | "optional">;

const REQUIRED_FIELDS = Object.entries(FIELD_PRESENCE).flatMap(([field, presence]) => (presence === "required" ? [field] : []));

/** Imports `<dir>/.factory/config.ts` and returns its `config` export. Throws an error that names the path when it can't. */
export async function loadConfig(dir: string): Promise<RepoConfig> {
  const path = join(dir, CONFIG_PATH);
  const fail = (reason: string): Error => new Error(`can't load the repository config from ${path}: ${reason}`);
  if (!existsSync(path)) throw fail("the file doesn't exist");

  let loaded: Record<string, unknown>;
  try {
    loaded = (await import(pathToFileURL(path).href)) as Record<string, unknown>;
  } catch (error) {
    throw fail(`importing it failed: ${errorText(error)}`);
  }

  const config = loaded["config"];
  if (typeof config !== "object" || config === null) throw fail("the module has no `config` export");
  const missing = REQUIRED_FIELDS.filter((field) => !(field in config));
  if (missing.length > 0) throw fail(`the config lacks ${missing.map((field) => `\`${field}\``).join(", ")}`);
  // The file is untrusted: a field can be there and hold no value.
  const { trust, tiers } = config as Partial<RepoConfig>;
  const problems = trustProblems(trust ?? [], Object.keys(tiers ?? {}));
  if (problems.length > 0) throw fail(`the \`trust\` entries break the base's limits: ${problems.join("; ")}`);
  return config as RepoConfig;
}
