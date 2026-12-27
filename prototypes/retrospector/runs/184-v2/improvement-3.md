# Recognize the '5-hour limit' usage-limit message

<!-- factory-improvement source=0 -->

## What happened

The specifier failed with "You've hit your 5-hour limit · resets 4:10am (UTC)". The factory retried within two minutes, failed again, and set the issue to Blocked. A person unblocked it about 17 hours later.

## Cause

`shared/usage-limit.ts` matches "you've hit your (usage |session |weekly )?limit" and "N-hour limit reached". The real message, "you've hit your 5-hour limit", matches neither pattern. The failure therefore counted as an attempt instead of parking the issue.

## What to change

Add a pattern for "you've hit your N-hour limit", and add a test with the exact message text. Check the other patterns against the current CLI output at the same time.

Files: `shared/usage-limit.ts`

From the Retrospective on [Check a promotion pull request against the Evidence rule](https://github.com/NerdIT-Tech/software-factory/issues/184).
