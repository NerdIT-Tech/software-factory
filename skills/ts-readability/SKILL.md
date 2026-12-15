---
name: ts-readability
description: "Improve TypeScript readability at the line level, covering naming, boolean prefixes, const and let, strict equality, comments, template literals, magic numbers, braces, and language footguns such as eval. Use for 'clean this up', 'rename these', 'add comments', 'make this more readable', or review nits about style, even when the user does not name a specific rule."
---

# ts-readability

One job: make each line say what it means, so the next reader does not have to run it in their head.

## Inputs

- Working (this task): the code under change.
- Reference (every run): [the rules](references/rules.md). R27 overrides the source guide; see the ledger in ts-best-practices.

## Process

1. Let the formatter and linter fix what they can (R08, R09, R21, R33). Do not hand-edit what a tool enforces.
2. Then fix what only a reader can judge: names (R06, R26), comments (R17), declaration placement (R27, R28).
3. Keep diffs small and mechanical; do not mix a rename pass with a logic change.

## Rules

Read [the rules](references/rules.md) before you apply them. Cite each rule by its ID.

## Output

A diff limited to naming, comments, and declaration changes, with findings tagged by rule ID.

## Check

Read the renamed identifiers in the diff without the old names. If you cannot tell what each one is for, the rename is not done.
