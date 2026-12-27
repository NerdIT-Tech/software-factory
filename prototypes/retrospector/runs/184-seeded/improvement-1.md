# The specifier doesn't check that the data a Spec reads exists in the code

<!-- factory-improvement source=0 -->

## What happened

The first Spec for this issue built a check on a comparison record that lacked the merge time and the Evidence entries. The Spec said only that the record format "isn't final" and told the implementer to stop and report a gap. The implementer did stop, and the Spec had to be rewritten as a different Spec for a different scope.

## Cause

The write-spec research steps say to read the code the issue names, and they don't say to open each record or interface that the Spec's acceptance criteria read and confirm each needed field. The Spec's "Depends on" list is never checked against what the criteria need. The gap goes to the implementer, which can only stop.

## What to change

Add a research step to `write-spec/references/research.md`. For each record, interface, or Blocker output that an acceptance criterion reads, open the code and confirm that each needed field exists. When a field is missing, write the Spec to add it, or declare a Blocker for the work that adds it. Don't leave the check to the implementer.

Files: `skills/write-spec/references/research.md`, `skills/write-spec/references/scope.md`, `prompts/implementer.md`

From the Retrospective on [Check a promotion pull request against the Evidence rule](https://github.com/NerdIT-Tech/software-factory/issues/184).
