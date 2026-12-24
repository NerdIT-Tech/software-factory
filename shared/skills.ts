// Gives one run exactly the Skills that its Role contract names (R-FACTORY-006).
//
// The base's marketplace file pins each plugin. For a run, this copies each
// named Skill, at its pinned version, into a plugin folder in the run directory,
// which the agent loads with `--plugin-dir`. It also turns off every other Skill
// that the agent could see: the ones that ship with Claude Code, the ones that
// claude.ai syncs or the user installed, and the ones in the checkout's
// `.claude/` directories.

import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { exec } from "./exec.ts";

/** The root of the Factory base, which is also the root of its own plugin. */
export const BASE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export const MARKETPLACE_PATH = join(BASE_ROOT, ".claude-plugin", "marketplace.json");

const FULL_SHA = /^[0-9a-f]{40}$/;

const pinnedSource = z.object({ source: z.literal("url"), url: z.url(), sha: z.string().regex(FULL_SHA, "pin a full commit SHA") });

const pluginEntry = z.object({
  name: z.string().min(1),
  source: z.union([z.literal("./"), pinnedSource]),
  /** Each ICM invariant that a third-party Skill breaks, keyed by Skill name. */
  icmDeviations: z.record(z.string(), z.string().min(1)).optional(),
  /** The reviewed content hash of each third-party Skill, keyed by Skill name, as `hashSkillFolder` computes it. */
  contentHashes: z.record(z.string(), z.string()).optional(),
});

const marketplaceSchema = z.object({ name: z.string().min(1), plugins: z.array(pluginEntry).min(1) });

export type Marketplace = z.infer<typeof marketplaceSchema>;
export type PluginEntry = z.infer<typeof pluginEntry>;

export function readMarketplace(path: string = MARKETPLACE_PATH): Marketplace {
  return marketplaceSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

/** A Skill as a Role contract names it: `<plugin>:<skill>`, the same name a person uses locally. */
export interface SkillRef {
  readonly plugin: string;
  readonly skill: string;
}

export function parseSkillRef(text: string): SkillRef {
  const match = /^([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9-]*)$/.exec(text);
  if (match === null || match[1] === undefined || match[2] === undefined) {
    throw new Error(`a Skill is named <plugin>:<skill>, not "${text}"`);
  }
  return { plugin: match[1], skill: match[2] };
}

/** Puts the repository at `url`, checked out at `sha`, into the empty directory `destination`. */
export type FetchPinned = (url: string, sha: string, destination: string) => Promise<void>;

/** Fetches only the pinned commit, so a moved tag or branch can't change what a run loads. */
export const fetchPinned: FetchPinned = async (url, sha, destination) => {
  mkdirSync(destination, { recursive: true });
  await exec("git", ["init", "--quiet", destination]);
  await exec("git", ["-C", destination, "fetch", "--quiet", "--depth", "1", url, sha]);
  await exec("git", ["-C", destination, "checkout", "--quiet", "FETCH_HEAD"]);
};

/** What a run needs to load its Skills and nothing else. */
export interface SkillGrant {
  /** One folder for each plugin, each holding only the named Skills. Passed as `--plugin-dir`. */
  readonly pluginDirs: readonly string[];
  /** Allow rules for the named Skills, for a role that runs with an allowlist. */
  readonly allow: readonly string[];
  /** Claude Code settings that turn off every Skill that the run doesn't name. */
  readonly settings: HiddenSkills;
}

/**
 * The Claude Code settings that hide every Skill a run doesn't name: the
 * bundled Skills, the built-in plugins, the ones that claude.ai syncs to the
 * account that the run signs in with, and the checkout's own.
 */
export interface HiddenSkills {
  readonly disableBundledSkills: true;
  readonly syncClaudeAiSkills: false;
  readonly syncClaudeAiPlugins: false;
  readonly enabledPlugins: Readonly<Record<string, false>>;
  readonly skillOverrides: Readonly<Record<string, "off">>;
}

/**
 * The built-in plugins of the pinned Claude Code version, whose Skills
 * `disableBundledSkills` doesn't reach. A Claude Code upgrade must check this
 * list again.
 */
export const BUILTIN_PLUGINS: readonly string[] = ["plugin-authoring@builtin"];

/**
 * The setting sources that a run reads. Leaving out "user" drops the plugins
 * and Skills installed for the user who runs the agent.
 */
export const RUN_SETTING_SOURCES = "project,local";

export interface GrantInput {
  readonly skills: readonly string[];
  /** The run directory, outside the checkout. */
  readonly runDir: string;
  /** The directories that the agent can read: its working directory and each added one. Their Skills and commands are turned off. */
  readonly checkouts: readonly string[];
  readonly marketplace?: Marketplace;
  readonly baseRoot?: string;
  readonly fetch?: FetchPinned;
}

export async function grantSkills(input: GrantInput): Promise<SkillGrant> {
  const marketplace = input.marketplace ?? readMarketplace();
  const baseRoot = input.baseRoot ?? BASE_ROOT;
  const fetch = input.fetch ?? fetchPinned;
  const refs = input.skills.map(parseSkillRef);

  const pluginDirs: string[] = [];
  for (const pluginName of [...new Set(refs.map((ref) => ref.plugin))]) {
    const entry = marketplace.plugins.find((plugin) => plugin.name === pluginName);
    if (entry === undefined) throw new Error(`the marketplace lists no plugin named "${pluginName}"`);
    const root = entry.source === "./" ? baseRoot : join(input.runDir, "sources", pluginName);
    if (entry.source !== "./") await fetch(entry.source.url, entry.source.sha, root);

    const pluginDir = join(input.runDir, "plugins", pluginName);
    mkdirSync(join(pluginDir, ".claude-plugin"), { recursive: true });
    writeFileSync(join(pluginDir, ".claude-plugin", "plugin.json"), `${JSON.stringify({ name: pluginName }, null, 2)}\n`);
    for (const ref of refs.filter((candidate) => candidate.plugin === pluginName)) {
      cpSync(skillDirectory(root, ref), join(pluginDir, "skills", ref.skill), { recursive: true });
    }
    pluginDirs.push(pluginDir);
  }

  const skillOverrides: Record<string, "off"> = {};
  for (const checkout of input.checkouts) {
    for (const name of checkoutSkillNames(checkout)) skillOverrides[name] = "off";
  }

  return {
    pluginDirs,
    allow: refs.map((ref) => `Skill(${ref.plugin}:${ref.skill})`),
    settings: {
      disableBundledSkills: true,
      syncClaudeAiSkills: false,
      syncClaudeAiPlugins: false,
      enabledPlugins: Object.fromEntries(BUILTIN_PLUGINS.map((plugin) => [plugin, false])),
      skillOverrides,
    },
  };
}

/** Thrown when a plugin has no folder with a `SKILL.md` for the requested Skill. */
export class MissingSkillError extends Error {}

/** Finds a Skill's folder in a plugin: the path that the plugin's manifest lists for it, or `skills/<skill>`. */
export function skillDirectory(pluginRoot: string, ref: SkillRef): string {
  const manifestPath = join(pluginRoot, ".claude-plugin", "plugin.json");
  const listed = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, "utf8")) as { skills?: unknown }).skills : undefined;
  const fromManifest = Array.isArray(listed) ? listed.find((path): path is string => typeof path === "string" && basename(path) === ref.skill) : undefined;
  const directory = join(pluginRoot, fromManifest ?? join("skills", ref.skill));
  if (!existsSync(join(directory, "SKILL.md"))) {
    throw new MissingSkillError(`plugin "${ref.plugin}" has no Skill named "${ref.skill}"`);
  }
  return directory;
}

/**
 * Hashes a Skill's folder: a SHA-256 over its regular files in sorted path
 * order, where each file contributes its `/`-separated relative path and the
 * SHA-256 of its bytes. Throws on a symlink. Returns `sha256:<64 hex digits>`.
 */
export function hashSkillFolder(folder: string): string {
  const files: string[] = [];
  const walk = (directory: string, prefix: string): void => {
    for (const entry of readdirSync(directory)) {
      const path = join(directory, entry);
      const relativePath = prefix === "" ? entry : `${prefix}/${entry}`;
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) throw new Error(`the Skill folder holds a symlink: ${relativePath}`);
      if (stat.isDirectory()) walk(path, relativePath);
      else files.push(relativePath);
    }
  };
  walk(folder, "");
  const hash = createHash("sha256");
  for (const relativePath of files.sort()) {
    hash.update(`${relativePath}\0${createHash("sha256").update(readFileSync(join(folder, relativePath))).digest("hex")}\n`);
  }
  return `sha256:${hash.digest("hex")}`;
}

const NOT_SEARCHED = new Set(["node_modules", ".git"]);

/** Names every Skill and command that the checkout holds under a `.claude/` directory, at any depth. */
export function checkoutSkillNames(checkout: string): string[] {
  const names = new Set<string>();
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory)) {
      if (NOT_SEARCHED.has(entry)) continue;
      const path = join(directory, entry);
      if (!statSync(path).isDirectory()) continue;
      if (entry === ".claude") {
        collect(join(path, "skills"), (name, isDirectory) => isDirectory && names.add(name));
        collect(join(path, "commands"), (name, isDirectory) => !isDirectory && name.endsWith(".md") && names.add(name.slice(0, -".md".length)));
      }
      visit(path);
    }
  };
  visit(checkout);
  return [...names].sort();
}

function collect(directory: string, add: (name: string, isDirectory: boolean) => unknown): void {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory)) add(entry, statSync(join(directory, entry)).isDirectory());
}
