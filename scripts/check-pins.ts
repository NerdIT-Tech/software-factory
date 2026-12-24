// Checks each third-party Skill pin against the content hash that the marketplace file stores (R-FACTORY-006).
// Run it apart from `npm test`, because it fetches each pin: `npx tsx scripts/check-pins.ts [<marketplace path>]`.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { contractSkills, PROMPT_ARGS, type PromptName } from "../shared/prompt.ts";
import { fetchPinned, hashSkillFolder, MARKETPLACE_PATH, MissingSkillError, parseSkillRef, readMarketplace, skillDirectory, type FetchPinned, type Marketplace } from "../shared/skills.ts";

export interface PinFailure {
  readonly plugin: string;
  /** The Skill, when the failure belongs to one. */
  readonly skill?: string;
  /** The line that the command prints: the plugin, the Skill where one applies, and the cause. */
  readonly message: string;
}

export interface CheckPinsInput {
  readonly marketplace: Marketplace;
  /** The Skills that the roles are granted, as `<plugin>:<skill>`. */
  readonly granted: readonly string[];
  readonly fetch?: FetchPinned;
}

/** Fetches each third-party pin that a role is granted a Skill from, and returns every failure. */
export async function checkPins(input: CheckPinsInput): Promise<PinFailure[]> {
  const fetch = input.fetch ?? fetchPinned;
  const refs = input.granted.map(parseSkillRef);
  const failures: PinFailure[] = [];
  const temporary = mkdtempSync(join(tmpdir(), "check-pins-"));
  try {
    for (const entry of input.marketplace.plugins) {
      if (entry.source === "./") continue;
      const skills = [...new Set(refs.filter((ref) => ref.plugin === entry.name).map((ref) => ref.skill))];
      if (skills.length === 0) continue;
      const root = join(temporary, entry.name);
      try {
        await fetch(entry.source.url, entry.source.sha, root);
      } catch (error) {
        failures.push({ plugin: entry.name, message: `${entry.name}: the commit ${entry.source.sha} can't be fetched: ${errorText(error)}` });
        continue;
      }
      for (const skill of skills) {
        const name = `${entry.name}:${skill}`;
        let computed: string;
        try {
          computed = hashSkillFolder(skillDirectory(root, { plugin: entry.name, skill }));
        } catch (error) {
          const cause = errorText(error);
          const missing = error instanceof MissingSkillError;
          failures.push({ plugin: entry.name, skill, message: `${name}: ${missing ? `the Skill is missing at the pinned commit ${entry.source.sha}` : cause}` });
          continue;
        }
        const stored = entry.contentHashes?.[skill];
        if (stored !== computed) {
          failures.push({ plugin: entry.name, skill, message: `${name}: the content hash differs. Stored: ${stored ?? "(none)"}. Computed: ${computed}.` });
        }
      }
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  return failures;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Every Skill that a Role contract grants. */
function grantedSkills(): string[] {
  const names = Object.keys(PROMPT_ARGS) as PromptName[];
  return [...new Set(names.flatMap((name) => contractSkills(name)))];
}

async function main(): Promise<void> {
  const marketplace = readMarketplace(process.argv[2] ?? MARKETPLACE_PATH);
  const failures = await checkPins({ marketplace, granted: grantedSkills() });
  for (const failure of failures) console.error(failure.message);
  if (failures.length > 0) {
    console.error(`${failures.length} pin check(s) failed.`);
    process.exitCode = 1;
    return;
  }
  console.log("Every pin matches its stored content hash.");
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) await main();
