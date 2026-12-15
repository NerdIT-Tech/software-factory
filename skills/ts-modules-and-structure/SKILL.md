---
name: ts-modules-and-structure
description: "Organize TypeScript code into modules with one job per module, no accidental globals, typed and validated configuration objects, i18n keys instead of hard-coded strings, and shared helpers where logic is duplicated. Use whenever the user asks how to structure files or folders, split a large module, handle config or environment settings, or hits global scope or ambient declaration problems."
---

# ts-modules-and-structure

One job: decide where code lives and how it is configured, so changes stay local.

## Inputs

- Working (this task): the module or folder tree, plus any config and environment access.
- Reference (every run): [the rules](references/rules.md). R12 is contested.

## Process

1. List each module's job in one sentence. A module with an "and" is a split candidate (R45).
2. Search for global writes, ambient declarations, and scattered `process.env` reads (R11, R41).
3. Propose the smallest move that fixes it; do not reorganize the whole tree for one smell.

## Rules

Read [the rules](references/rules.md) before you apply them. Cite each rule by its ID.

## Output

A proposed tree (old path to new path) or a diff, with each move tagged by rule ID.

## Check

Review the proposed moves before any file is renamed. Check that every import that pointed at a moved file still resolves.
