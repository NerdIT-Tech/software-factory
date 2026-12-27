# write-spec defers checking that a Blocker's record has the fields the Spec reads

<!-- factory-improvement source=0 -->

## What happened

The first Spec for this issue told the implementer to 'read the record when you build this' and to stop if the fields were missing. The fields were missing, so the implementer stopped with SPEC_GAP. A person had to relabel the issue, and the specifier had to rewrite the Spec as a prerequisite. This cost a full spec, implement and block cycle.

## Cause

references/research.md tells the specifier to read the code the issue names. It doesn't tell it to confirm that each record, field or read that the Spec depends on already exists in code. The Spec's 'Further notes' may defer that check to the implementer, who can only stop.

## What to change

Add a step to references/research.md. For each existing record, field or read that the Spec's 'Depends on' relies on, open the code and confirm it holds what the Spec needs, even when an open Blocker owns it. If it doesn't, make the prerequisite change the first Spec and the dependent work a later Spec. Forbid 'read it when you build' deferrals for facts the specifier can check on disk.

Files: `skills/write-spec/references/research.md`, `skills/write-spec/references/scope.md`, `prompts/implementer.md`

From the Retrospective on [Check a promotion pull request against the Evidence rule](https://github.com/NerdIT-Tech/software-factory/issues/184).
