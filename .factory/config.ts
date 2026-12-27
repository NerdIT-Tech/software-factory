// This repository's config for its own factory base: the only code outside the
// base that knows about this repository. The base loads it from
// .factory/config.ts at run time. The RepoConfig type comes from the base's
// contract entry point, contract.ts.
//
// The base is also the first adopter of itself: it changes the code that other
// repositories install, so a change to its published surface is a one-way door.

import type { DoorRule, RepoConfig, ScopeResult } from "../contract.ts";

/** The base's published surface: the entry points, the command, the package manifest, the prompts, the Skills, and the plugin marketplace. */
const PUBLISHED_SURFACE: readonly RegExp[] = [/^contract\.ts$/, /^testing\.ts$/, /^bin\//, /^package\.json$/, /^prompts\//, /^skills\//, /^\.claude-plugin\//];

const publishedSurface: DoorRule = ({ paths }) => {
  const touched = paths.find((path) => PUBLISHED_SURFACE.some((pattern) => pattern.test(path)));
  return touched === undefined ? undefined : { door: "one-way", reason: `it changes the published surface in ${touched}` };
};

/** The area of every path that `AREAS` doesn't map: `test/`, the lockfile, and so on. */
const FALLBACK_AREA = "deps";

/** The minor areas: they give way to any other area in a change. */
const MINOR_AREAS: readonly string[] = ["docs", FALLBACK_AREA];

/** The hub areas: they give way to one other area in a change, but not to two. */
const HUB_AREAS: readonly string[] = ["shared"];

/** The areas of the base, by top-level directory. The first match wins. */
const AREAS: readonly (readonly [RegExp, string])[] = [
  [/^spec\//, "spec"],
  [/^implement\//, "implement"],
  [/^pr-review\//, "review"],
  [/^address-review\//, "address"],
  [/^closeout\//, "closeout"],
  [/^setup\//, "setup"],
  [/^prompts\//, "prompts"],
  [/^shared\//, "shared"],
  [/^(?:contract|testing|cli|run)\.ts$|^bin\//, "cli"],
  [/^\.(?:github|devcontainer)\//, "ci"],
  [/^release-please|^\.release-please/, "release"],
  [/^(?:skills|\.claude-plugin)\//, "skills"],
  [/^docs\/|^[^/]+\.md$/, "docs"],
];

function areaOf(path: string): string {
  return AREAS.find(([pattern]) => pattern.test(path))?.[1] ?? FALLBACK_AREA;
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
    breaking:
      "A change to `contract.ts`, `testing.ts`, the `software-factory` command, the package manifest, or a role prompt changes what adopting repositories see. Removing or renaming an export or a command is breaking.",
    door: "A change to the published surface (`contract.ts`, `testing.ts`, `bin/`, `package.json`, `prompts/`, `skills/`, or `.claude-plugin/`) is one-way, because adopting repositories pin a release tag and read it. A change to a protected path in the human-review tier is also one-way.",
    specRules:
      "A Spec targets exactly one area of the base: spec, implement, review, address, closeout, setup, prompts, skills, shared, cli, ci, release, or docs. `docs` and `deps` give way to any one area. `shared` gives way to one other area, so a change to `shared/` and one job group takes the job group's scope.",
  },
};
