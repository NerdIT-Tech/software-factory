# A replaced Spec leaves the issue title and pull request title stale, and the addresser can't fix a title finding

<!-- factory-improvement source=0 -->

## What happened

The second Spec changed the issue's subject to the prerequisite change, but the pull request opened under the old issue title. The reviewer correctly flagged the title as claiming out-of-scope work. The addresser had to decline, because editing a pull request is forbidden, so the pull request went to a person.

## Cause

references/scope.md says the first Spec replaces the issue but doesn't say to retitle it. The specifier prompt has no output for a title. The addresser prompt forbids pull request edits and has no route for a finding that only needs a title change. The title therefore keeps the original note's subject.

## What to change

Let the specifier output a title when the first Spec changes the issue's subject, and have the factory apply it to the issue. Or have the publish step take the pull request title from the Spec or the implementer's notes. Also have the reviewer and addresser treat a title-only finding as a person's task without stopping the review loop.

Files: `skills/write-spec/references/scope.md`, `prompts/specifier.md`, `prompts/addresser.md`

From the Retrospective on [Check a promotion pull request against the Evidence rule](https://github.com/NerdIT-Tech/software-factory/issues/184).
