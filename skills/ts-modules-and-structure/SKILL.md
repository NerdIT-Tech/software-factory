---
name: ts-modules-and-structure
description: "Organize TypeScript code into modules with one job per module, no accidental globals, typed and validated configuration objects, i18n keys instead of hard-coded strings, and shared helpers where logic is duplicated. Use whenever the user asks how to structure files or folders, split a large module, handle config or environment settings, or hits global scope or ambient declaration problems."
---

# ts-modules-and-structure

One job: decide where code lives and how it is configured, so changes stay local.

## Inputs

- Working (this task): the module or folder tree, plus any config and environment access.
- Reference (every run): the rules below. R12 is contested.

## Process

1. List each module's job in one sentence. A module with an "and" is a split candidate (R45).
2. Search for global writes, ambient declarations, and scattered `process.env` reads (R11, R41).
3. Propose the smallest move that fixes it; do not reorganize the whole tree for one smell.

## Rules

### R11 Avoid globals
ES modules already scope their names, so the old script-tag collision problem is mostly gone. What remains: writes to `globalThis` or `window`, `declare global` blocks that are not filling a real environment gap, mutable module-level singletons, and files with no `import` or `export`, which TypeScript treats as global scripts. Set `moduleDetection: "force"` to treat every file as a module, and export explicitly.

### R12 Avoid mixing with other technologies (contested)
Keep markup, styling, and logic separable. Component frameworks colocate them on purpose (JSX, CSS modules), so apply the principle as "separate concerns by module even when files sit together", not "separate file types". Do not assemble HTML strings from data by hand; that invites injection (see R20 and R24).

### R41 Allow configuration and translation
Gather values likely to change into one typed config object with defaults, validated once at startup (see R20), and pass it in rather than importing a global. Read environment variables in exactly one place. User-facing text goes through an i18n library using keys, not literals scattered through code.

### R45 Modularization
One job per module. When the same logic appears in two or three places and has to change together, extract a helper; do not build a generic helper for logic that merely looks similar. Export a small surface and keep the rest private.

## Output

A proposed tree (old path to new path) or a diff, with each move tagged by rule ID.

## Check

Review the proposed moves before any file is renamed. Check that every import that pointed at a moved file still resolves.
