---
name: ts-review
description: "Run a staged TypeScript review that produces a review.md of findings, each citing a rule ID (R01 to R50) with a concrete fix. Use whenever the user asks to review TypeScript, a diff, a PR, or a file, says 'is this good TypeScript', 'audit this code', or wants a second opinion before merging. It runs a tooling gate first, then types, logic, async and errors, and readability, loading only the skill each stage needs."
---

# ts-review

One job: turn "is this good TypeScript" into a short, ordered list of findings a person can accept or reject one by one.

## Inputs

- Working (this run): the diff or files to review, and the project's tsconfig and lint config.
- Reference (every run): the ts-* skill named in each stage below. Load a stage's skill only when you reach that stage. A Role contract that adopts this Skill must also grant and name every Skill that its stages load (R-FACTORY-006), or the stages can't load them.
- Template: [the review template](references/review-template.md).

## Stages

Each stage's output is a section of `review.md`. Do not start a stage until the one before it is written.

| Stage | Question | Skill to load |
|---|---|---|
| 01 gate | Does it build, lint, and pass tests? | none; run `tsc --noEmit`, the linter, the tests |
| 02 types | Are boundaries validated and `any` gone? | ts-type-design |
| 03 logic | Are functions single-purpose and effects contained? | ts-functions-and-flow |
| 04 async-errors | Is every promise awaited and every failure visible? | ts-async-and-errors |
| 05 readability | Do names, comments, and declarations say what they mean? | ts-readability |

Add ts-modules-and-structure if the diff moves files or adds configuration, and ts-web-delivery if the code runs in a browser. If the run can't execute commands, stage 01 reads the CI results for the change instead and says so in the review. If the gate fails, stop after stage 01 and report; reviewing style on a broken build wastes the reviewer's time.

## Process

1. Run stage 01 and paste the command output summary into the review.
2. For each later stage, load its skill, read the diff against that skill's rules, and record findings.
3. Write each finding with: severity, file and line, rule ID, the problem and the mechanism that makes it a problem in one sentence, and a concrete fix.
4. Sort by severity: blocker (unsound types, swallowed errors, unvalidated input, a failing gate), should (design and maintainability), nit (a tool could catch it).
5. List contested rules you applied or overruled, with the reason.
6. State what the review did not verify (behavior not covered by tests, performance not measured, code outside the diff).

## Writing the findings

Lead with the problem, not with praise. Be specific and constructive, in the tone of a colleague who wants the change to land. Do not claim more than you checked: if you read the code but did not run it, say so.

## Output

`review.md`, built from [the review template](references/review-template.md).

## Check

`review.md` exists, and every finding has a severity, a file and line, a rule ID from R01 to R50, and a concrete fix. The review lists what it did not verify. A person then reads `review.md` and applies only the findings they accept.
