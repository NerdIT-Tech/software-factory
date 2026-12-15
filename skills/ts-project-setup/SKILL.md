---
name: ts-project-setup
description: "Set up or audit a TypeScript project's tooling: tsconfig strictness, ESLint with typescript-eslint, a formatter, a test runner, and unused-import cleanup. Use whenever the user mentions tsconfig, strict mode, linting, Prettier or Biome, 'migrate to strict', 'add tests to a TS project', or asks why TypeScript is not catching bugs, even if they do not name these tools."
---

# ts-project-setup

One job: make the compiler, linter, formatter, and tests do the enforcing so review does not have to.

## Inputs

- Working (this task): `package.json`, `tsconfig*.json`, the ESLint and formatter config, the test setup.
- Reference (every run): [the rules](references/rules.md). Rule text lives only here; the ledger in ts-best-practices has status and rationale.

## Process

1. Read the existing configs before proposing anything. Existing choices win (R01).
2. Compare against R03, R01, R02, R44. List gaps, smallest diff first.
3. For an existing codebase, enable flags one at a time and record the error count each flag adds, so the person can choose the order.
4. Prefer a maintained tool over a hand-written script or rule.

## Rules

Read [the rules](references/rules.md) before you apply them. Cite each rule by its ID.

## Output

A minimal config diff, plus a table of "flag, new errors it surfaces" if the codebase is not yet strict.

## Check

For a codebase that is not yet strict, the error table lists each flag that the config diff enables, with the new errors it surfaces. The diff enables no flag that the table doesn't list, and it never enables all flags at once in a legacy repo. A person then picks the flag order.
