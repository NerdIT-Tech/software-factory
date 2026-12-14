// Checks that every Issue type the Repository config names exists for the
// repository. The setup wizard (setup/wizard.sh) runs it. Issue types belong to
// the organization, so this only warns and never creates one (R-FACTORY-004).
// It exits with MISSING_EXIT when a type is missing, so the wizard can tell
// that apart from a check that couldn't run.

import { isMain } from "../shared/env.ts";
import type { RepoConfig } from "../shared/config.ts";
import { gh } from "../shared/gh.ts";
import { loadConfig } from "../shared/load-config.ts";

/** Returns each Issue type that `commitTypes` or `spec.templates` names and `available` lacks, once, in config order. */
export function missingIssueTypes(config: RepoConfig, available: readonly string[]): string[] {
  const named = [...config.commitTypes, ...config.spec.templates].map(([issueType]) => issueType);
  return [...new Set(named)].filter((name) => !available.includes(name));
}

// GitHub allows an organization far fewer than 100 Issue types, so one page
// holds them all and a type past the page can't be reported as missing.
const QUERY = "query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { issueTypes(first: 100) { nodes { name } } } }";

/** The exit code when the Repository config names an Issue type that the repository lacks. */
const MISSING_EXIT = 2;

/** Returns a GraphQL node's `name` when it is a string, or undefined. */
function nameOf(node: unknown): string | undefined {
  if (typeof node !== "object" || node === null) return undefined;
  const { name } = node as { name?: unknown };
  return typeof name === "string" ? name : undefined;
}

/**
 * Lists the names of the Issue types that `repository` ("owner/name") can use,
 * or returns undefined when GitHub reports no Issue types for it at all.
 */
async function issueTypesOf(repository: string): Promise<string[] | undefined> {
  const [owner = "", name = ""] = repository.split("/");
  const { stdout } = await gh(["api", "graphql", "-f", `query=${QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "--jq", ".data.repository.issueTypes"]);
  const issueTypes: unknown = JSON.parse(stdout.trim() === "" ? "null" : stdout);
  if (typeof issueTypes !== "object" || issueTypes === null) return undefined;
  const nodes: unknown = (issueTypes as { nodes?: unknown }).nodes;
  if (!Array.isArray(nodes)) return [];
  return nodes.map(nameOf).filter((name): name is string => name !== undefined);
}

if (isMain(import.meta.url)) {
  const config = await loadConfig(process.cwd());
  const repository = process.env["GH_REPO"] ?? (await gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"])).stdout.trim();
  const available = await issueTypesOf(repository);
  if (available === undefined) {
    console.log(`${repository} has no Issue types, so every issue gets the default commit type and the full Spec template.`);
    process.exit(0);
  }
  const missing = missingIssueTypes(config, available);
  if (missing.length > 0) {
    console.error(`The Repository config names Issue types that ${repository} lacks: ${missing.join(", ")}.`);
    console.error("An organization owner creates them under Settings > Planning > Issue types. Until then, those rules never match.");
    process.exit(MISSING_EXIT);
  }
  console.log("Every Issue type that the Repository config names exists.");
}
