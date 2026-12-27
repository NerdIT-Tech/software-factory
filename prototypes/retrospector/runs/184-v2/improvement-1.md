# Make the specifier confirm that a Spec's inputs exist in code, and split out the missing piece

<!-- factory-improvement source=0 -->

## What happened

The first Spec for the issue built a check that reads a run record. The record lacked the merge time and the Evidence entries that the check needs. The Spec's own notes said that the record's format wasn't final and told the implementer to stop and report a gap. The implementer did stop with SPEC_GAP, and a person had to send the issue back to the specifier. The replacement Spec built the missing record fields first, and the check moved to a second Spec.

## Cause

`skills/write-spec/references/research.md` tells the specifier to read the code that the issue names. It never tells the specifier to check that each fact the Spec reads from another change or open issue exists in code today. `references/scope.md` covers splitting by scope and declaring Blockers, but it doesn't say what to do when a prerequisite is missing. The specifier left that check to the implementer, and the implementer prompt requires a stop in that case.

## What to change

Add a step to `research.md`. For each record, field, or function that the Spec reads and that another issue or change owns, open the code and confirm that it holds what the Spec needs. If it doesn't, make the missing piece the first Spec, and declare the later Spec as blocked by it. Don't hand the implementer a Spec that tells it to stop on a gap that the specifier can see.

Files: `skills/write-spec/references/research.md`, `skills/write-spec/references/scope.md`

From the Retrospective on [Check a promotion pull request against the Evidence rule](https://github.com/NerdIT-Tech/software-factory/issues/184).
