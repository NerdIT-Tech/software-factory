// This repository's config for its own factory base: the only code outside the
// base that knows about this repository. The base loads it from
// .factory/config.ts at run time. The RepoConfig type comes from the base's
// contract entry point, contract.ts.
//
// The base is also the first adopter of itself: it changes the code that other
// repositories install, so a change to its published surface is a one-way door.

import type { RepoConfig, ScopeResult } from "../contract.ts";
import { breakingText, doorText, publishedSurface } from "./published-surface.ts";

/**
 * How an area yields to the others in one change:
 *
 *   - `main`: never gives way, so two main areas are refused.
 *   - `hub`: gives way to one other area, but not to two.
 *   - `minor`: gives way to any other area. When only minor areas change, the last one listed wins.
 */
type Rank = "main" | "hub" | "minor";

interface Area {
  /** The Conventional Commit scope of a change to this area. */
  readonly scope: string;
  /** A trailing `/` means every path under that directory, and `*` stands for any text in a top-level file name. */
  readonly paths: readonly string[];
  readonly rank: Rank;
}

/** The area of every path that no other area lists: `test/`, the lockfile, and so on. */
export const FALLBACK_AREA: Area = { scope: "deps", paths: [], rank: "minor" };

/**
 * The areas of the base, listed once. `prScope` and `specRulesText` both read
 * this table, so the prompt can't drift from the check. The first match wins.
 */
export const AREAS: readonly Area[] = [
  { scope: "spec", paths: ["spec/"], rank: "main" },
  { scope: "implement", paths: ["implement/"], rank: "main" },
  { scope: "review", paths: ["pr-review/"], rank: "main" },
  { scope: "address", paths: ["address-review/"], rank: "main" },
  { scope: "closeout", paths: ["closeout/"], rank: "main" },
  { scope: "retrospective", paths: ["retrospective/"], rank: "main" },
  { scope: "setup", paths: ["setup/"], rank: "main" },
  { scope: "prompts", paths: ["prompts/"], rank: "main" },
  { scope: "shared", paths: ["shared/"], rank: "hub" },
  { scope: "cli", paths: ["contract.ts", "testing.ts", "cli.ts", "run.ts", "bin/"], rank: "main" },
  { scope: "ci", paths: [".github/", ".devcontainer/"], rank: "main" },
  { scope: "release", paths: ["release-please*", ".release-please*"], rank: "main" },
  { scope: "skills", paths: ["skills/", ".claude-plugin/"], rank: "main" },
  { scope: "docs", paths: ["docs/", "*.md"], rank: "minor" },
  FALLBACK_AREA,
];

/** The scopes of the areas with `rank`, in table order. */
const scopesOf = (rank: Rank): string[] => AREAS.filter((area) => area.rank === rank).map((area) => area.scope);

function matches(entry: string, path: string): boolean {
  if (entry.endsWith("/")) return path.startsWith(entry);
  const [start = "", end] = entry.split("*");
  if (end === undefined) return path === entry;
  return !path.includes("/") && path.startsWith(start) && path.endsWith(end);
}

function areaOf(path: string): Area {
  return AREAS.find((area) => area.paths.some((entry) => matches(entry, path))) ?? FALLBACK_AREA;
}

const code = (names: readonly string[]): string => names.map((name) => `\`${name}\``).join(", ");

/** The text for `promptContext.specRules`: the rule that `prScope` applies to the paths in a Spec's `## Files` section. */
function specRulesText(): string {
  const listed = AREAS.filter((area) => area !== FALLBACK_AREA).map((area) => `\`${area.scope}\` (${code(area.paths)})`);
  return [
    "A Spec targets exactly one area of the base, and the paths in its `## Files` section decide which one.",
    `These are the areas and their paths: ${listed.join("; ")}.`,
    `Every other path, such as \`test/\` or \`.factory/\`, belongs to \`${FALLBACK_AREA.scope}\`.`,
    ...scopesOf("minor").map((scope, index, minors) => `\`${scope}\` gives way to any other area${index === 0 ? "" : ` except ${code(minors.slice(0, index))}`}.`),
    ...scopesOf("hub").map((scope) => `\`${scope}\` gives way to one other area, so a change to \`${scope}\` and one job group takes the job group's scope.`),
    "Paths in two areas that don't give way need two Specs. No two Specs in one answer may target the same area.",
  ].join(" ");
}

/**
 * One Conventional Commit scope for a change. `docs` and `deps` (which holds
 * `test/`, the lockfile, and other unmapped paths) give way to any other area,
 * so a change and its tests share one scope. `shared` gives way to exactly one
 * other area, so a change to `shared/` and one job group takes the job group's
 * scope; two job groups are still refused.
 */
function prScope(paths: readonly string[]): ScopeResult {
  const scopes = new Set(paths.map((path) => areaOf(path).scope));
  for (const minor of scopesOf("minor")) {
    if (scopes.size > 1) scopes.delete(minor);
  }
  const hubs = scopesOf("hub");
  const nonHubs = [...scopes].filter((scope) => !hubs.includes(scope));
  if (nonHubs.length <= 1) return { scope: nonHubs[0] ?? [...scopes][0] ?? "docs" };
  return { error: `the change spans several areas: ${[...nonHubs].sort().join(", ")}` };
}

export const config: RepoConfig = {
  defaultBranch: "main",
  tiers: {
    neverEdit: [".github/workflows/", ".release-please-manifest.json", "CHANGELOG.md"],
    humanReview: [".github/", ".devcontainer/", ".factory/", "docs/adrs/", "AGENTS.md", "CLAUDE.md", "GLOSSARY.md", ".release-please-config.json"],
  },
  doorRules: [publishedSurface],
  scaffold: () => ({}),
  verifyCommands: ["npm run typecheck", "npm test"],
  prScope,
  commitTypes: [
    ["Bug", "fix"],
    ["Docs", "docs"],
    ["Feature", "feat"],
  ],
  defaultCommitType: "feat",
  priorityLabels: [],
  reviewChecks: { workflows: ["ci"], timeoutSeconds: 1800 },
  spec: {
    templates: [["Bug", "bug"]],
    finalCriteria: (scope) => ["`npm run typecheck` passes.", "`npm test` passes.", `The \`ci\` workflow passes for the \`${scope}\` area.`],
    extraSections: () => [],
    extraProblems: () => [],
  },
  promptContext: {
    standards:
      "Read `AGENTS.md`, `GLOSSARY.md`, and every ADR that `AGENTS.md` says binds and whose `applies_to` glob matches a path that you change. Cite the rule `id` (for example, `R-FACTORY-001`) wherever a rule decides something.",
    testing:
      "Run `npm run typecheck` and `npm test`. The base's own Flow tests use the fake host from `test/fake-host.ts`, the Test support's tests use only `testing.ts`, and both use the fixture config in `test/fixture-config.ts`. They never call GitHub or a model.",
    breaking: breakingText(),
    door: doorText(),
    specRules: specRulesText(),
  },
};
