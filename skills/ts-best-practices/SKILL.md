---
name: ts-best-practices
description: "Entry point and router for writing, reviewing, or refactoring TypeScript. Use this skill first whenever the user asks for TypeScript code, a TypeScript review, a tsconfig or lint setup, type design, or says 'make this TypeScript better', 'clean this up', or 'is this idiomatic TS'. It routes to the focused ts-* skills (project setup, type design, functions and flow, readability, async and errors, modules, web delivery, review) and holds the rule ledger R01 to R50. Load it, then load only the one skill the task needs, or two if the task spans concerns."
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

A run can load only the Skills that its Role contract grants and names (R-FACTORY-006), so a Role contract that adopts this router must name each Skill it routes to.

Load one skill per task, two if the task spans concerns. Loading all eight defeats the point: each skill is sized so that its rules plus the code under change fit comfortably in context.

## Precedence

The project's own settings win, and a rule that a tool can enforce wins a conflict. See [precedence and departures](references/precedence.md).

## Rule IDs

R01 to R50 keep the numbering of the source guide's table of contents. When reporting a finding or justifying a change, cite the ID, for example "R16: split `render(isCompact)` into two functions". Open `references/ledger.md` when a rule is disputed, or when you need its status (kept, adapted, contested, overridden) and the reason.

## Install and verify

Keep all nine folders together in one skills directory. Cross references use skill names, not paths, so each skill still loads alone, but a lone skill loses this router and the ledger. To verify the pack is internally consistent (every rule has exactly one home, names match folders, descriptions fit): `python3 references/check_pack.py <skills-dir>`. `test/skills.test.ts` runs it, so a rule with two homes or a wrong ledger row fails CI.

## Attribution

Rules adapted from andredesousa/typescript-best-practices (MIT). Pack structure follows the Interpretable Context Methodology as implemented in RinDig/icm-architect (MIT). The copyright notices and license text are in [the notices](references/NOTICE.md).

## Check

Every finding or change cites a rule ID. Each contested rule that you overruled says so, with the reason in one sentence.
