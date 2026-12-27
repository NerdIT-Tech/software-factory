# Give a re-scoped Spec a way to correct the pull request title

<!-- factory-improvement source=0 -->

## What happened

The Spec was replaced with a narrower one, but the issue title still described the original check. The pull request title came from the issue title, so it claimed work that the Spec put out of scope. The reviewer correctly flagged it. The addresser can't edit a pull request, so it made no change and the factory labeled the pull request `agent: needs human`. The pull request waited about two days until a person renamed it.

## Cause

`implement/pr-body.ts` builds the title only from the issue title through `prTitle` and `subjectFrom`. The specifier replaces the issue body but not the title. The addresser prompt forbids editing a pull request, and the implementer prompt gives the implementer no way to propose a title. A finding about the title therefore has no stage that can fix it.

## What to change

Let the title subject come from the Spec or from the implementer's notes. For example, the implementer writes a one-line subject that matches what it delivered, and `prTitle` uses it when present. Alternatively, have the spec flow update the issue title when it replaces a Spec. Either change lets the factory fix a title finding without a person.

Files: `implement/pr-body.ts`, `prompts/implementer.md`, `prompts/addresser.md`

From the Retrospective on [Check a promotion pull request against the Evidence rule](https://github.com/NerdIT-Tech/software-factory/issues/184).
