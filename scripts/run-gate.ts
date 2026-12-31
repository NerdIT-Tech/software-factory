// Decides whether a conditional CI gate applies to a change, and runs the gate when it does.
// `npm run gate:mutation` and `npm run gate:pins` call it: `tsx scripts/run-gate.ts <gate>`.
// On a pull request, a gate runs only when the change touches a file that the gate checks. On any
// other event, and on a local run, the gate always runs. A failure to decide fails the command, so
// an error never counts as a skip.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { errorText } from "../shared/error-text.ts";

const POLICY_MODULES_FILE = "policy-modules.json";

/** For each gate, the files whose change triggers it. A gate's name is also the name of the npm script that runs it with no condition. */
const GATES: ReadonlyMap<string, () => readonly string[]> = new Map([
  ["mutation", () => [...(JSON.parse(readFileSync(POLICY_MODULES_FILE, "utf8")) as string[]), POLICY_MODULES_FILE, "stryker.config.mjs"]],
  ["pins", () => [".claude-plugin/marketplace.json"]],
]);

/** Lists the files that a pull request changes, by comparing the merge commit that GitHub checks out with its first parent. */
function changedFiles(): string[] {
  try {
    // Only a merge commit has a second parent. Any other commit's first parent isn't the base branch.
    execFileSync("git", ["rev-parse", "--quiet", "--verify", "HEAD^2"], { stdio: ["ignore", "ignore", "inherit"] });
    // Without rename detection, a rename lists both the old path and the new path.
    const output = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    return output.split("\0").filter((path) => path !== "");
  } catch (error) {
    throw new Error("Git can't list the changed files. A pull request needs its merge commit and both parents, which a checkout with a depth of 2 fetches.", { cause: error });
  }
}

/** Runs a gate's npm script, and returns its exit status. */
function runScript(name: string): number {
  const { status, error } = spawnSync("npm", ["run", name], { stdio: "inherit" });
  if (error !== undefined) throw error;
  // A signal that ends the script leaves no status.
  return status ?? 1;
}

function main(gate: string): number {
  const triggers = GATES.get(gate);
  if (triggers === undefined) throw new Error(`Unknown gate "${gate}". The gates are ${[...GATES.keys()].join(", ")}.`);

  if (process.env["GITHUB_EVENT_NAME"] !== "pull_request") {
    console.log(`Running the ${gate} gate, because this isn't a pull request.`);
    return runScript(gate);
  }

  const checked = new Set(triggers());
  const matches = changedFiles().filter((path) => checked.has(path));
  if (matches.length === 0) {
    console.log(`Skipped the ${gate} gate, because the pull request changes no file that the gate checks.`);
    return 0;
  }
  console.log(`Running the ${gate} gate, because the pull request changes ${matches.join(", ")}.`);
  return runScript(gate);
}

try {
  process.exitCode = main(process.argv[2] ?? "");
} catch (error) {
  console.error(errorText(error));
  process.exitCode = 1;
}
