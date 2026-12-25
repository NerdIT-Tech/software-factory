// Type-aware lint for the source and test code. `npm run lint` runs it, and
// test/lint.test.ts checks what it reports.

import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  // Local worktrees and scratch files. They hold other checkouts, not this one's code.
  globalIgnores([".claude/", ".scratch/"]),
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // node:test runs each registered test itself, so a call such as it() needs no await.
      "@typescript-eslint/no-floating-promises": [
        "error",
        { allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["describe", "it", "suite", "test", "only", "skip", "todo"] }] },
      ],
      // The preset, with numbers allowed. Options replace the preset's options, so each one is here.
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowAny: false, allowBoolean: false, allowNever: false, allowNullish: false, allowNumber: true, allowRegExp: false },
      ],
    },
  },
  {
    // An async fake matches an async interface without awaiting anything.
    files: ["**/*.test.ts", "test/**/*.ts"],
    rules: { "@typescript-eslint/require-await": "off" },
  },
  {
    // tsconfig.json doesn't include JavaScript files, so they have no type information.
    files: ["**/*.js", "**/*.mjs"],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
