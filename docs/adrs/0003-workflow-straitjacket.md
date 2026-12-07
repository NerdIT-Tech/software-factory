---
id: R-FACTORY-003
applies_to: [".github/workflows/**", ".github/actions/**", "shared/workflow-rules.ts"]
status: accepted
---

# A model runs only where thinking is needed

MUST: Run a model only in an Agent step, which is a step that runs a factory job whose manifest credential is `agent`. No other step holds `CLAUDE_CODE_OAUTH_TOKEN`, whether the step, its job, or the workflow passes it.
MUST: Make every other step a pinned `uses:` action or a one-line `run:` that calls tested TypeScript. The line starts with `node_modules/.bin/tsx run.ts <job>`, `npm run <script>`, or `npm ci`.
MUST: Take every action from one of three tiers, and prefer them in this order:

1. GitHub-owned actions (`actions/*`) and the third-party actions on the allowlist. Pin each by its full commit SHA, with a version comment, for example `# v7.0.1`.
2. The actions and reusable workflows in `NerdIT-Tech/.github`. Pin each by a component version tag, `<component>-v<major>.<minor>.<patch>`, for example `setup-factory-v1.2.3`. A branch is not a valid pin.
3. Local composite actions in `.github/actions/`. They need no pin.

MUST: Make each deterministic job safe to run again. Give it a test that runs it twice against the fake host and checks that the second run changes nothing.
MUST NOT: Use an action that is on no tier. Adding an action to the allowlist is a deliberate change to `shared/workflow-rules.ts`.
MUST NOT: Add a baseline entry. The test fails on a stale entry, so remove an entry in the change that fixes its step.

## Allowlist

A third-party action belongs on the allowlist when it has at least 1,000 stars and a commit in the last 12 months. Today the allowlist holds `jdx/mise-action` and `googleapis/release-please-action`.

## Why

A model is slow, costs money, and gives a different answer each time. Inline shell is also hard to test and hard to run again. When only an Agent step thinks and every other step is a pinned action or a tested one-line call, the part of a workflow that can surprise a maintainer is small and named. A pinned action can't change under a run, and a closed list of tiers means a new dependency is a deliberate choice.

Today's workflows break these rules. `test/workflows.test.ts` carries a baseline of the known violations, one entry for each step. A violation that isn't in the baseline fails the test, and so does a baseline entry that no longer violates, so the baseline can only shrink. Each violation names the workflow file, the job, the step, and the rule. A change to a workflow removes the entries that it fixes.

The checks cover workflow files only. The run-twice tests for deterministic jobs belong to later changes.

## Verify

    npm test
