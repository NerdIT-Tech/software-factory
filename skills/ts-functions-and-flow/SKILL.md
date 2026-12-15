---
name: ts-functions-and-flow
description: "Write and refactor TypeScript functions and control flow with guard clauses, small single-purpose functions, options objects, no boolean flag parameters, array methods over manual loops, exhaustive switches, pure functions, immutability, and contained side effects. Use whenever the user asks to refactor, simplify, de-nest, split a long function, or review function design, or says code is hard to test or hard to follow."
---

# ts-functions-and-flow

One job: shape functions so each does one thing, is easy to test, and reads top to bottom.

## Inputs

- Working (this task): the functions under change and their call sites.
- Reference (every run): [the rules](references/rules.md). R18 and R34 are contested; say when you overrule them.

## Process

1. Name each function's one job in a sentence. If you need "and", split it (R14, R16).
2. Flatten with guard clauses (R13), then reduce parameters (R15).
3. Separate computation from effects (R30, R32), then check mutation (R31).
4. Re-run the tests after every structural change, not at the end.

## Rules

Read [the rules](references/rules.md) before you apply them. Cite each rule by its ID.

## Output

The refactored functions, with each change tagged by rule ID in the summary (for example "R16: split `render`").

## Check

Read the call sites, not just the new functions. A refactor that is clean in isolation but makes callers awkward has failed R15 or R16.
