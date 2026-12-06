// This repository's config for the factory base: the only module under
// .sandcastle/ that knows about this repository. The base reads it through the
// RepoConfig type in shared/config.ts, and repo/config.test.ts tests it through
// the flows.
//
// It knows the layout (one Feature per `src/<id>/`, its tests in `test/<id>/`)
// but never names a Feature: it finds Feature ids from the paths and trees it
// is given, so a new Feature needs no change here (ADR 0009).

import type { DoorRule, RepoConfig, RevisionReader, ScopeResult, SpecCheckInput } from "../shared/config.ts";
import { sectionOf } from "../spec/spec-output.ts";

const MANIFEST = "devcontainer-feature.json";

/** A path inside one Feature's source or test directory. */
const FEATURE_PATH = /^(src|test)\/([^/]+)\//;

/** The fixed repository scopes, which conventional-commits.yml also allows (R-CI-001). */
const REPO_SCOPES: readonly string[] = ["ci", "docs", "deps", "devcontainer", "release"];

/**
 * Maps a path that isn't in a Feature to one repository scope. The first
 * match wins; anything unmatched is `ci`.
 */
const FIXED_SCOPES: readonly (readonly [RegExp, string])[] = [
  [/^\.github\/dependabot\.ya?ml$/, "deps"],
  [/^\.devcontainer\//, "devcontainer"],
  [/^\.release-please-(?:config|manifest)\.json$/, "release"],
  [/^docs\//, "docs"],
  [/^[^/]+\.md$/, "docs"],
];

function fixedScopeOf(path: string): string {
  return FIXED_SCOPES.find(([pattern]) => pattern.test(path))?.[1] ?? "ci";
}

/** The Feature ids that `paths` touch under `src/<id>/` or `test/<id>/`, sorted. */
function featuresIn(paths: readonly string[], dirs: readonly string[] = ["src", "test"]): string[] {
  const ids = paths.flatMap((path) => {
    const match = FEATURE_PATH.exec(path);
    return match?.[1] !== undefined && match[2] !== undefined && dirs.includes(match[1]) ? [match[2]] : [];
  });
  return [...new Set(ids)].sort();
}

/**
 * One Conventional Commit scope for a change. A change to one Feature takes
 * that Feature's id, even when it also touches repository files (a new Feature
 * adds its release-please entry). Otherwise the fixed scope of the paths, where
 * `docs` gives way to any other scope.
 */
function prScope(paths: readonly string[]): ScopeResult {
  const features = featuresIn(paths);
  if (features.length > 1) {
    return { error: `the change spans several Features: ${features.join(", ")}` };
  }
  if (features[0] !== undefined) {
    return { scope: features[0] };
  }
  const scopes = new Set(paths.map(fixedScopeOf));
  if (scopes.size > 1) scopes.delete("docs");
  if (scopes.size > 1) {
    return { error: `the change spans several scopes: ${[...scopes].sort().join(", ")}` };
  }
  return { scope: [...scopes][0] ?? "ci" };
}

// ----- Door rules (ADR 0007, R-FACTORY-001) -----------------------------------

/** The Features that exist in a revision: one per directory under `src/`. */
async function featuresAt(revision: RevisionReader): Promise<string[]> {
  return revision.list("src");
}

/** A Feature directory that the base doesn't have is a new Feature, and always one-way. */
const newFeature: DoorRule = async ({ base, head, paths }) => {
  const existing = await featuresAt(base);
  const present = await featuresAt(head);
  const added = featuresIn(paths, ["src"]).filter((id) => !existing.includes(id) && present.includes(id));
  if (added.length === 0) return undefined;
  return { door: "one-way", reason: `it adds a new Feature (${added.map((id) => `\`${id}\``).join(", ")}), so a person approves its id and volume names before the first release` };
};

/** Absolute paths that a Feature's scripts install into. */
const INSTALL_PATH = /\/(?:usr\/local|opt)\/[^\s"'`;|&<>()]*/g;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Splits a mount string (`source=x,target=y,type=volume`) into its fields. */
function mountFields(mount: unknown): Record<string, unknown> {
  if (isRecord(mount)) return mount;
  if (typeof mount !== "string") return {};
  return Object.fromEntries(
    mount.split(",").flatMap((part) => {
      const index = part.indexOf("=");
      return index < 0 ? [] : [[part.slice(0, index).trim(), part.slice(index + 1).trim()]];
    }),
  );
}

const show = (value: unknown): string => (value === undefined ? "(none)" : JSON.stringify(value));

/**
 * The facts that make up a Feature's published surface (GLOSSARY.md), one
 * string each: its id, each option's type and default, each mount's source
 * (the volume name) and target, each `containerEnv` value that is an absolute
 * path, and each `/usr/local/` or `/opt/` path that its scripts name.
 */
async function surfaceOf(revision: RevisionReader, id: string): Promise<Set<string> | undefined> {
  const text = await revision.readFile(`src/${id}/${MANIFEST}`);
  if (text === undefined) return undefined;
  const parsed: unknown = JSON.parse(text);
  const doc = isRecord(parsed) ? parsed : {};
  const facts = new Set<string>([`id ${show(doc["id"])}`]);
  for (const [name, option] of Object.entries(isRecord(doc["options"]) ? doc["options"] : {})) {
    const fields = isRecord(option) ? option : {};
    facts.add(`option "${name}" type ${show(fields["type"])}`);
    facts.add(`option "${name}" default ${show(fields["default"])}`);
  }
  for (const mount of Array.isArray(doc["mounts"]) ? doc["mounts"] : []) {
    const fields = mountFields(mount);
    facts.add(`volume ${show(fields["source"])}`);
    facts.add(`mount target ${show(fields["target"])}`);
  }
  for (const [name, value] of Object.entries(isRecord(doc["containerEnv"]) ? doc["containerEnv"] : {})) {
    if (typeof value === "string" && value.startsWith("/")) facts.add(`containerEnv "${name}" path ${show(value)}`);
  }
  for (const file of (await revision.list(`src/${id}`)).filter((name) => name.endsWith(".sh"))) {
    for (const match of (await revision.readFile(`src/${id}/${file}`))?.matchAll(INSTALL_PATH) ?? []) {
      facts.add(`install path "${match[0].replace(/\/+$/, "")}"`);
    }
  }
  return facts;
}

/**
 * Diffs each changed Feature's published surface between base and head. A
 * fact that the base has and the head lacks was removed or changed, which is
 * one-way. So is a volume that the head adds, because its first release locks
 * in the name. Other facts the head adds (a new option) are not.
 */
const publishedSurface: DoorRule = async ({ base, head, paths }) => {
  const reasons: string[] = [];
  for (const id of featuresIn(paths, ["src"])) {
    const before = await surfaceOf(base, id);
    if (before === undefined) continue;
    const after = await surfaceOf(head, id);
    if (after === undefined) {
      reasons.push(`it removes the Feature \`${id}\``);
      continue;
    }
    const lost = [...before].filter((fact) => !after.has(fact));
    if (lost.length > 0) {
      reasons.push(`it removes or changes the published surface of \`${id}\`: ${lost.join("; ")}`);
    }
    const volumes = [...after].filter((fact) => fact.startsWith("volume ") && !before.has(fact));
    if (volumes.length > 0) {
      reasons.push(`it adds a volume to \`${id}\`, and the first release locks in its name: ${volumes.join("; ")}`);
    }
  }
  return reasons.length === 0 ? undefined : { door: "one-way", reason: reasons.join(". ") };
};

// ----- Scaffold (R-FEAT-001) ---------------------------------------------------

/**
 * A new Feature needs `version.txt` and `CHANGELOG.md` (R-FEAT-001), but they
 * are never-edit paths, so the implement publish job writes them: the
 * version from the manifest, and an empty changelog for release-please.
 */
const scaffold: RepoConfig["scaffold"] = async ({ base, head, paths }) => {
  const existing = await featuresAt(base);
  const files: Record<string, string> = {};
  for (const id of featuresIn(paths, ["src"]).filter((name) => !existing.includes(name))) {
    const text = await head.readFile(`src/${id}/${MANIFEST}`);
    if (text === undefined) continue;
    const parsed: unknown = JSON.parse(text);
    const version = isRecord(parsed) && typeof parsed["version"] === "string" ? parsed["version"] : undefined;
    if (version !== undefined && (await head.readFile(`src/${id}/version.txt`)) === undefined) {
      files[`src/${id}/version.txt`] = `${version}\n`;
    }
    if ((await head.readFile(`src/${id}/CHANGELOG.md`)) === undefined) {
      files[`src/${id}/CHANGELOG.md`] = "# Changelog\n";
    }
  }
  return files;
};

// ----- Spec rules (stories 7 and 9-11 in #69) ---------------------------------

/** The fixed scopes are not Features; every other scope is a Feature id. */
const isFeatureScope = (scope: string): boolean => !REPO_SCOPES.includes(scope);

const RELEASE_CONFIG = ".release-please-config.json";

/** The extra sections a spec for a Feature that doesn't exist yet must have. */
const NEW_FEATURE_SECTIONS = ["Test kind", "onCreate.sh", "Release-please entry"] as const;

async function isNewFeature(input: SpecCheckInput): Promise<boolean> {
  return isFeatureScope(input.scope) && !(await featuresAt(input.base)).includes(input.scope);
}

/** Every spec ends with these two criteria (ADR 0008, R-FACTORY-002). */
function finalCriteria(scope: string): readonly string[] {
  return ["`mise run check` passes.", `The \`test-features\` CI job passes for \`${scope}\`.`];
}

async function extraProblems(input: SpecCheckInput): Promise<string[]> {
  const { scope, files, spec } = input;
  if (!isFeatureScope(scope)) return [];
  const problems: string[] = [];
  const releaseFiles = files.filter((path) => /^src\/[^/]+\/(?:version\.txt|CHANGELOG\.md)$/.test(path));
  if (releaseFiles.length > 0) {
    problems.push(`the "## Files" section lists ${releaseFiles.join(", ")}, which agents never write: release-please updates them, and the implement publish job adds them for a new Feature (R-FEAT-001)`);
  }
  if (files.some((path) => path.startsWith(`src/${scope}/`)) && !files.some((path) => path.startsWith(`test/${scope}/`))) {
    problems.push(`the "## Files" section changes src/${scope}/ but lists nothing under test/${scope}/, and no Feature change ships without tests`);
  }
  if (!(await isNewFeature(input))) return problems;
  const testKind = sectionOf(spec, "Test kind");
  if (testKind !== undefined && !/\b(?:standalone|scenario)\b/i.test(testKind)) {
    problems.push('the "## Test kind" section must say standalone or scenario, and why');
  }
  const onCreate = sectionOf(spec, "onCreate.sh");
  if (onCreate !== undefined && !/^\W*(?:yes|no)\b/i.test(onCreate)) {
    problems.push('the "## onCreate.sh" section must start with yes or no, and say why (R-FEAT-002)');
  }
  if (!files.includes(RELEASE_CONFIG)) {
    problems.push(`a new Feature needs a release-please entry, so the "## Files" section must list ${RELEASE_CONFIG}`);
  }
  return problems;
}

// ----- Prompt context -------------------------------------------------------------

const promptContext: RepoConfig["promptContext"] = {
  standards: [
    "Read `AGENTS.md` first; it holds this repository's rules.",
    "Then read every ADR in `docs/adrs/` whose `applies_to` front matter matches a path you change or review, and follow its MUST and MUST NOT lines.",
    "Cite rule ids such as `R-FEAT-002` when you name a rule, and use the terms in `GLOSSARY.md` (Feature, published surface, Spec, Door).",
    "Write prose in the Google developer documentation style (`.agents/skills/google-tech-writing/SKILL.md`).",
  ].join(" "),
  testing: [
    "Each Feature lives in `src/<id>/`, and its tests live in `test/<id>/`: a standalone `test.sh`, or a `scenarios.json` with its scripts for Features with volumes or lifecycle hooks (ADR 0004).",
    "A change to a Feature's source also changes or adds its tests.",
    "A new Feature's `version.txt` and `CHANGELOG.md` come from the implement publish job after you finish, so never create them (R-FEAT-001).",
    "Never run Docker or `devcontainer features test`: CI runs the Feature tests in the `test-features` job (ADR 0008). Run `mise run check` instead.",
  ].join(" "),
  breaking: [
    "A breaking change alters an existing Feature's published surface (`GLOSSARY.md`): it renames or removes the Feature `id` or an option, changes an option's type or default,",
    "renames a volume or changes a mount target, or moves a path that `install.sh` or `onCreate.sh` installs into. Adding an option with a default isn't breaking.",
  ].join(" "),
  door: [
    "A pull request is one-way when it changes an existing Feature's published surface, adds a volume to a Feature, adds a new Feature, or touches a human-review path (ADR 0007, R-FACTORY-001).",
    "A script diffs each Feature's manifest and scripts between base and head and already sets one-way for those cases; you may raise the door for anything else hard to reverse, but never lower it.",
  ].join(" "),
  specRules: [
    "A Spec targets exactly one Feature (scope: its `id`) or the repository's tooling (scope: `ci`, `docs`, `deps`, `devcontainer`, or `release`), never several Features; split a wider change into one Spec per Feature.",
    "A Spec that changes `src/<id>/` also lists `test/<id>/` in `## Files`.",
    "A Spec for a new Feature also has these sections: `## Test kind` (standalone or scenario, with the reason), `## onCreate.sh` (yes or no, with the reason, per R-FEAT-002),",
    "and `## Release-please entry` (the entry it adds to `.release-please-config.json`, which `## Files` lists).",
    "Never list `version.txt`, `CHANGELOG.md`, or `.github/workflows/` files: release-please and people own them.",
    "For a new Feature, the implement publish job adds `version.txt` (from the manifest's `version`) and `CHANGELOG.md` after the implementer finishes, so the implementer never creates them.",
  ].join(" "),
};

// ----- The config ---------------------------------------------------------------

/** The person who owns every human-review path in .github/CODEOWNERS. */
export const MAINTAINER = "@michaeldcanady";

export const config: RepoConfig = {
  defaultBranch: "main",
  tiers: {
    neverEdit: [".github/workflows/", "src/*/version.txt", "src/*/CHANGELOG.md"],
    humanReview: [
      ".github/",
      ".agents/",
      ".sandcastle/",
      ".claude/",
      "AGENTS.md",
      "CLAUDE.md",
      "docs/adrs/",
      ".release-please-config.json",
      ".release-please-manifest.json",
      ".mise.toml",
      ".devcontainer/",
    ],
  },
  doorRules: [newFeature, publishedSurface],
  scaffold,
  verifyCommands: ["mise run check"],
  prScope,
  commitTypes: [
    ["bug", "fix"],
    ["documentation", "docs"],
    ["enhancement", "feat"],
  ],
  defaultCommitType: "feat",
  priorityLabels: [],
  reviewChecks: { workflows: ["Test Dev Container Features in Containers"], timeoutSeconds: 3600 },
  spec: {
    templates: [["bug", "bug"]],
    finalCriteria,
    extraSections: async (input) => ((await isNewFeature(input)) ? NEW_FEATURE_SECTIONS : []),
    extraProblems,
  },
  promptContext,
};
