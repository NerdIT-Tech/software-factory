// This repository's config for its own factory base: the only code outside the
// base that knows about this repository. The base loads it from
// .factory/config.ts at run time. The RepoConfig type comes from the base's
// contract entry point, contract.ts.
//
// The base is also the first adopter of itself: it changes the code that other
// repositories install, so a change to its published surface is a one-way door.

import type { RepoConfig, ScopeResult } from "../contract.ts";
import { breakingText, doorText, publishedSurface } from "./published-surface.ts";

/** The area of every path that `AREAS` doesn't map: `test/`, the lockfile, and so on. */
export const FALLBACK_AREA = "deps";

/** The minor areas: they give way to any other area in a change. When only minor areas change, the last one listed wins. */
export const MINOR_AREAS: readonly string[] = ["docs", FALLBACK_AREA];

/** The hub areas: they give way to one other area in a change, but not to two. */
export const HUB_AREAS: readonly string[] = ["shared"];

/**
 * The areas of the base and the paths of each, listed once. `prScope` and
 * `specRulesText` both read this table, so the prompt can't drift from the
 * check. A trailing `/` means every path under that directory, and `*` stands
 * for any text in a top-level file name. The first match wins.
 */
export const AREAS: readonly (readonly [area: string, paths: readonly string[]])[] = [
  ["spec", ["spec/"]],
  ["implement", ["implement/"]],
  ["review", ["pr-review/"]],
  ["address", ["address-review/"]],
  ["closeout", ["closeout/"]],
  ["setup", ["setup/"]],
  ["prompts", ["prompts/"]],
  ["shared", ["shared/"]],
  ["cli", ["contract.ts", "testing.ts", "cli.ts", "run.ts", "bin/"]],
  ["ci", [".github/", ".devcontainer/"]],
  ["release", ["release-please*", ".release-please*"]],
  ["skills", ["skills/", ".claude-plugin/"]],
  ["docs", ["docs/", "*.md"]],
];

function matches(entry: string, path: string): boolean {
  if (entry.endsWith("/")) return path.startsWith(entry);
  const [start = "", end] = entry.split("*");
  if (end === undefined) return path === entry;
  return !path.includes("/") && path.startsWith(start) && path.endsWith(end);
}

function areaOf(path: string): string {
  return AREAS.find(([, paths]) => paths.some((entry) => matches(entry, path)))?.[0] ?? FALLBACK_AREA;
}

const code = (names: readonly string[]): string => names.map((name) => `\`${name}\``).join(", ");

/** The text for `promptContext.specRules`: the rule that `prScope` applies to the paths in a Spec's `## Files` section. */
function specRulesText(): string {
  return [
    "A Spec targets exactly one area of the base, and the paths in its `## Files` section decide which one.",
    `These are the areas and their paths: ${AREAS.map(([area, paths]) => `\`${area}\` (${code(paths)})`).join("; ")}.`,
    `Every other path, such as \`test/\` or \`.factory/\`, belongs to \`${FALLBACK_AREA}\`.`,
    ...MINOR_AREAS.map((area, index) => `\`${area}\` gives way to any other area${index === 0 ? "" : ` except ${code(MINOR_AREAS.slice(0, index))}`}.`),
    ...HUB_AREAS.map((area) => `\`${area}\` gives way to one other area, so a change to \`${area}\` and one job group takes the job group's scope.`),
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
  const areas = new Set(paths.map(areaOf));
  for (const minor of MINOR_AREAS) {
    if (areas.size > 1) areas.delete(minor);
  }
  const nonHubAreas = [...areas].filter((area) => !HUB_AREAS.includes(area));
  if (nonHubAreas.length <= 1) return { scope: nonHubAreas[0] ?? [...areas][0] ?? "docs" };
  return { error: `the change spans several areas: ${[...nonHubAreas].sort().join(", ")}` };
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
      "Run `npm run typecheck` and `npm test`. Flow tests use the fake host from `testing.ts` and the fixture config in `test/fixture-config.ts`; they never call GitHub or a model.",
    breaking: breakingText(),
    door: doorText(),
    specRules: specRulesText(),
  },
};
