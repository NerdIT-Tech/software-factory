# A pull request keeps the title of a replaced Spec, and the addresser can't fix a title finding

<!-- factory-improvement source=0 -->

## What happened

After the Spec was replaced, the pull request opened with the old issue title, which claimed the out-of-scope promotion check. The reviewer rightly raised it as a Spec finding. The addresser can't edit a pull request, so it pushed nothing and the pull request went to a person, who renamed it.

## Cause

The pull request title follows the issue title, which a replaced Spec doesn't update. The reviewer's Spec finding about the title is one that the addresser prompt forbids it to fix ("Don't ... edit a pull request"). Each such finding therefore costs a human round. I couldn't see the code that sets the title.

## What to change

When the specifier replaces or narrows an issue's scope, the factory retitles the issue to match the new Spec, so the pull request opens with the right title. Alternatively, the publish job sets the pull request title from the Spec's problem statement.

Files: `prompts/addresser.md`, `prompts/specifier.md`

From the Retrospective on [Check a promotion pull request against the Evidence rule](https://github.com/NerdIT-Tech/software-factory/issues/184).
