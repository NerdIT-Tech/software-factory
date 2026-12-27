// Mutation testing for the policy modules. `npm run mutation` runs it, and
// test/quality-gates.test.ts checks what it covers and its floor.

import { readFileSync } from "node:fs";

/** The policy modules, which policy-modules.json lists. */
const policyModules = JSON.parse(readFileSync(new URL("policy-modules.json", import.meta.url), "utf8"));

/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
  mutate: policyModules,
  // The run fails when the mutation score is below `break`.
  thresholds: { break: 65 },
  testRunner: "tap",
  tap: {
    // These globs leave out the test that spawns the CLI, as the coverage command does.
    // They also leave out the published-surface test. It compiles the source files and compares
    // their types, which fails on the code that Stryker rewrites. It tests no policy module.
    testFiles: ["**/!(cli).test.ts", ".factory/**/!(published-surface).test.ts"],
    nodeArgs: ["--import", "tsx", "--test-reporter=tap"],
  },
  // Local worktrees, scratch files, and secrets don't belong in the sandbox.
  ignorePatterns: [".claude", ".scratch", ".env"],
  reporters: ["clear-text", "progress", "html"],
  // Git ignores node_modules, and so does each test that scans the repository's files.
  htmlReporter: { fileName: "node_modules/.cache/mutation/index.html" },
  tempDirName: "node_modules/.cache/stryker",
  cleanTempDir: "always",
};
