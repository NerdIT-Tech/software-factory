---
name: ts-best-practices
description: "Entry point and router for writing, reviewing, or refactoring TypeScript. Use this skill first whenever the user asks for TypeScript code, a TypeScript review, a tsconfig or lint setup, type design, or says 'make this TypeScript better', 'clean this up', or 'is this idiomatic TS'. It routes to the focused ts-* skills (project setup, type design, functions and flow, readability, async and errors, modules, web delivery, review) and holds the rule ledger R01 to R50. Load it, then load only the one skill the task needs."
---

# TypeScript best practices: router

One job: pick the ts-* skill that fits the task, then get out of the way. This file routes. It holds no rules.

## Route

| The task is | Load |
|---|---|
| Starting or fixing a project: tsconfig, linting, formatting, tests, imports | ts-project-setup |
| Designing types, removing `any`, validating external data | ts-type-design |
| Writing or refactoring functions and control flow | ts-functions-and-flow |
| Naming, comments, declarations, line-level hygiene | ts-readability |
| Promises, async/await, errors, streams | ts-async-and-errors |
| File and module layout, globals, configuration | ts-modules-and-structure |
| Browser code: DOM, script loading, bundle size, main-thread work | ts-web-delivery |
| Reviewing a diff or file end to end | ts-review (it calls the others in order) |

Load one skill per task, two if the task spans concerns. Loading all eight defeats the point: each skill is sized so that its rules plus the code under change fit comfortably in context.

## Precedence

1. The project's own tsconfig, lint, and formatter settings win over any rule here (R01).
2. Rules marked contested or adapted in the ledger are defaults, not mandates. When you overrule one, say so and give the reason in one sentence.
3. When two rules conflict, follow the one a tool can enforce.

## Rule IDs

R01 to R50 keep the numbering of the source guide's table of contents. When reporting a finding or justifying a change, cite the ID, for example "R16: split `render(isCompact)` into two functions". Open `references/ledger.md` when a rule is disputed, or when you need its status (kept, adapted, contested, overridden) and the reason.

## Where this pack departs from its source

The source is a general JavaScript and TypeScript guideline with a browser-performance slant. It cites TSLint (deprecated in favor of typescript-eslint), repeats a few micro-performance claims (fastest loop, raw JS is faster), and in two places contradicts itself (R18 vs R19, R27 vs R08). The ledger marks each of these instead of following them silently. Overridden rules are the ones where this pack chooses differently from the source; check them before trusting the pack on a team that follows the source literally.

## Install and verify

Keep all nine folders together in one skills directory. Cross references use skill names, not paths, so each skill still loads alone, but a lone skill loses this router and the ledger. To verify the pack is internally consistent (every rule has exactly one home, names match folders, descriptions fit): `python3 references/check_pack.py <skills-dir>`.

## Attribution

Rules adapted from andredesousa/typescript-best-practices (MIT). Pack structure follows the Interpretable Context Methodology as implemented in RinDig/icm-architect (MIT).

## Check

Every finding or change cites a rule ID. Each contested rule that you overruled says so, with the reason in one sentence.
