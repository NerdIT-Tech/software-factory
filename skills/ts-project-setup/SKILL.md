---
name: ts-project-setup
description: "Set up or audit a TypeScript project's tooling: tsconfig strictness, ESLint with typescript-eslint, a formatter, a test runner, and unused-import cleanup. Use whenever the user mentions tsconfig, strict mode, linting, Prettier or Biome, 'migrate to strict', 'add tests to a TS project', or asks why TypeScript is not catching bugs, even if they do not name these tools."
---

# ts-project-setup

One job: make the compiler, linter, formatter, and tests do the enforcing so review does not have to.

## Inputs

- Working (this task): `package.json`, `tsconfig*.json`, the ESLint and formatter config, the test setup.
- Reference (every run): the rules below. Rule text lives only here; the ledger in ts-best-practices has status and rationale.

## Process

1. Read the existing configs before proposing anything. Existing choices win (R01).
2. Compare against R03, R01, R02, R44. List gaps, smallest diff first.
3. For an existing codebase, enable flags one at a time and record the error count each flag adds, so the person can choose the order.
4. Prefer a maintained tool over a hand-written script or rule.

## Rules

### R01 Follow conventions
Put the team's conventions in config so tools enforce them: ESLint with typescript-eslint, plus a formatter (Prettier or Biome). Start from a published ruleset rather than inventing rules; the source suggests the Airbnb guide as a base, and the team adapts it. A convention that is not enforced by a tool will drift.

### R02 Testing
New features and modules ship with tests. Use a maintained runner with TypeScript support (Vitest or Jest). Test behavior through the public surface, not private helpers.

### R03 Strict configuration
Enable `strict`, plus the three extra flags from the source:

```json
{
  "compilerOptions": {
    "strict": true,
    "noImplicitReturns": true,
    "noUnusedLocals": true,
    "forceConsistentCasingInFileNames": true
  }
}
```

`strict` is an umbrella for more than the four flags the source names: `noImplicitAny`, `noImplicitThis`, `alwaysStrict`, `strictNullChecks`, `strictFunctionTypes`, `strictBindCallApply`, `strictPropertyInitialization`, and `useUnknownInCatchVariables`. For a legacy codebase, turn these on individually instead and tighten over time.

Beyond the source, worth proposing separately because each one creates new errors: `noUncheckedIndexedAccess` (array and record reads become possibly `undefined`) and `noImplicitOverride`.

### R44 Organize and remove unused imports
The source names TSLint rules; TSLint is deprecated, so use the current equivalents: `noUnusedLocals` (the compiler flags unused imports), `@typescript-eslint/no-unused-vars`, and import ordering from the formatter or an ESLint import-order rule. `@typescript-eslint/consistent-type-imports` keeps type-only imports explicit. Wire these into a pre-commit or CI step so nobody sorts imports by hand.

## Output

A minimal config diff, plus a table of "flag, new errors it surfaces" if the codebase is not yet strict.

## Check

Read the diff and the error table. Pick the flag order; do not let the agent bulk-enable flags in a legacy repo.
