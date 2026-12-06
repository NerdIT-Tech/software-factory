// A minimal repository config for the base's flow tests. It describes an
// imaginary repository of components under `pkg/<name>/`, each with tests under
// `tests/<name>/`. It uses no names from any real repository.

import type { DoorRule, RepoConfig, ScopeResult, SpecCheckInput } from "../shared/config.ts";

const COMPONENT = /^(?:pkg|tests)\/([^/]+)\//;
const TOOLING = "tooling";

function prScope(paths: readonly string[]): ScopeResult {
  const scopes = new Set(paths.map((path) => COMPONENT.exec(path)?.[1] ?? TOOLING));
  if (scopes.size > 1) {
    return { error: `the change spans several scopes: ${[...scopes].sort().join(", ")}` };
  }
  return { scope: [...scopes][0] ?? TOOLING };
}

/** A component whose `name.txt` changes is one-way. */
const renamedComponent: DoorRule = async ({ base, head, paths }) => {
  for (const path of paths.filter((entry) => /^pkg\/[^/]+\/name\.txt$/.test(entry))) {
    const before = await base.readFile(path);
    const after = await head.readFile(path);
    if (before !== undefined && before !== after) {
      return { door: "one-way", reason: `it renames the component in ${path}` };
    }
  }
  return undefined;
};

async function newComponents(input: SpecCheckInput): Promise<string[]> {
  const existing = await input.base.list("pkg");
  const named = input.files.flatMap((path) => /^pkg\/([^/]+)\//.exec(path)?.[1] ?? []);
  return [...new Set(named)].filter((name) => !existing.includes(name));
}

export const fixtureConfig: RepoConfig = {
  defaultBranch: "main",
  tiers: {
    neverEdit: ["pkg/*/VERSION"],
    humanReview: ["config/", "RULES.md"],
  },
  doorRules: [renamedComponent],
  scaffold: () => ({}),
  verifyCommands: ["make check"],
  prScope,
  commitTypes: [
    ["bug", "fix"],
    ["docs", "docs"],
  ],
  defaultCommitType: "feat",
  priorityLabels: ["urgent"],
  reviewChecks: { workflows: ["ci"], timeoutSeconds: 60 },
  spec: {
    templates: [["bug", "bug"]],
    finalCriteria: (scope) => ["`make check` passes.", `The \`ci\` workflow passes for \`${scope}\`.`],
    extraSections: async (input) => ((await newComponents(input)).length > 0 ? ["Test kind"] : []),
    extraProblems: (input) =>
      input.files.some((path) => path.startsWith(`pkg/${input.scope}/`)) && !input.files.some((path) => path.startsWith(`tests/${input.scope}/`))
        ? [`the "## Files" section changes pkg/${input.scope}/ but lists nothing under tests/${input.scope}/`]
        : [],
  },
  promptContext: {
    standards: "Read RULES.md.",
    testing: "Tests live under tests/<name>/.",
    breaking: "Renaming a component is breaking.",
    door: "A rename is one-way.",
    specRules: "A spec for a new component adds a `## Test kind` section.",
  },
};
