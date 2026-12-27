<retrospective>
{
  "summary": "The factory built a good pull request from the replacement Spec, but the first Spec was unbuildable and the implementer stopped on it. A person also had to retitle the pull request, which the addresser can't do.",
  "grades": {
    "scoping": {
      "value": "poor",
      "reason": "The first Spec asked for the promotion check but relied on a record with no merge time and no Evidence. The implementer stopped with SPEC_GAP, and the specifier replaced the Spec with a narrower one.",
      "evidence": ["issue/body-2.md", "issue/comment-7901519432.md", "issue/body-3.md"],
      "explainedBy": "improvement 1"
    },
    "implementation": {
      "value": "mixed",
      "reason": "The factory fixed the one `should` finding itself (1084d0d). The two person commits changed only nits, so they don't count as corrections.",
      "evidence": ["pr-198/commits.md", "pr-198/review-6472899134.md", "pr-198/review-6472922926.md", "pr-198/review-6472931197.md"]
    },
    "review": {
      "value": "mixed",
      "reason": "The first review missed the `should` finding on `mergedAt: null`. A later review reported it on a line the person's commit didn't change, and the factory fixed it before the merge.",
      "evidence": ["pr-198/review-6434880862.md", "pr-198/review-6472899134.md"]
    }
  },
  "codeGradeNotes": {},
  "keeps": [],
  "improvements": [
    {
      "target": "base",
      "title": "Make the specifier confirm that a Spec's inputs exist in code, and split out the missing piece",
      "problem": "The first Spec for the issue built a check that reads a run record. The record lacked the merge time and the Evidence entries that the check needs. The Spec's own notes said that the record's format wasn't final and told the implementer to stop and report a gap. The implementer did stop with SPEC_GAP, and a person had to send the issue back to the specifier. The replacement Spec built the missing record fields first, and the check moved to a second Spec.",
      "cause": "`skills/write-spec/references/research.md` tells the specifier to read the code that the issue names. It never tells the specifier to check that each fact the Spec reads from another change or open issue exists in code today. `references/scope.md` covers splitting by scope and declaring Blockers, but it doesn't say what to do when a prerequisite is missing. The specifier left that check to the implementer, and the implementer prompt requires a stop in that case.",
      "change": "Add a step to `research.md`. For each record, field, or function that the Spec reads and that another issue or change owns, open the code and confirm that it holds what the Spec needs. If it doesn't, make the missing piece the first Spec, and declare the later Spec as blocked by it. Don't hand the implementer a Spec that tells it to stop on a gap that the specifier can see.",
      "paths": ["base/skills/write-spec/references/research.md", "base/skills/write-spec/references/scope.md"],
      "evidence": ["issue/body-2.md", "issue/comment-7901519432.md", "issue/body-3.md"]
    },
    {
      "target": "base",
      "title": "Give a re-scoped Spec a way to correct the pull request title",
      "problem": "The Spec was replaced with a narrower one, but the issue title still described the original check. The pull request title came from the issue title, so it claimed work that the Spec put out of scope. The reviewer correctly flagged it. The addresser can't edit a pull request, so it made no change and the factory labeled the pull request `agent: needs human`. The pull request waited about two days until a person renamed it.",
      "cause": "`implement/pr-body.ts` builds the title only from the issue title through `prTitle` and `subjectFrom`. The specifier replaces the issue body but not the title. The addresser prompt forbids editing a pull request, and the implementer prompt gives the implementer no way to propose a title. A finding about the title therefore has no stage that can fix it.",
      "change": "Let the title subject come from the Spec or from the implementer's notes. For example, the implementer writes a one-line subject that matches what it delivered, and `prTitle` uses it when present. Alternatively, have the spec flow update the issue title when it replaces a Spec. Either change lets the factory fix a title finding without a person.",
      "paths": ["base/implement/pr-body.ts", "base/prompts/implementer.md", "base/prompts/addresser.md"],
      "evidence": ["pr-198/pull-request.md", "pr-198/review-6434880862.md", "pr-198/comment-7901710445.md", "pr-198/commits.md"]
    },
    {
      "target": "base",
      "title": "Recognize the '5-hour limit' usage-limit message",
      "problem": "The specifier failed with \"You've hit your 5-hour limit · resets 4:10am (UTC)\". The factory retried within two minutes, failed again, and set the issue to Blocked. A person unblocked it about 17 hours later.",
      "cause": "`shared/usage-limit.ts` matches \"you've hit your (usage |session |weekly )?limit\" and \"N-hour limit reached\". The real message, \"you've hit your 5-hour limit\", matches neither pattern. The failure therefore counted as an attempt instead of parking the issue.",
      "change": "Add a pattern for \"you've hit your N-hour limit\", and add a test with the exact message text. Check the other patterns against the current CLI output at the same time.",
      "paths": ["base/shared/usage-limit.ts"],
      "evidence": ["issue/comment-7879667808.md", "issue/comment-7879690100.md"]
    }
  ],
  "seenAgain": [
    {
      "url": "https://github.com/NerdIT-Tech/software-factory/issues/226",
      "adds": "On this issue the specifier hit the limit twice in two minutes and went to Blocked. `spec/steps.ts` runs the specifier with no usage-limit check, although `specFetch` already honors a waiting label. The retry gap here was 2 minutes against a reset about 50 minutes away.",
      "evidence": ["issue/comment-7879667808.md", "issue/comment-7879690100.md"]
    }
  ],
  "oneOffs": [
    {
      "text": "The person's commits d117597 and fe23ed7 changed only nits (a schema derivation and a type assertion). They don't lower the implementation grade.",
      "evidence": ["pr-198/commits.md", "pr-198/review-6472922926.md", "pr-198/review-6472931197.md"]
    }
  ],
  "fixedSince": []
}
</retrospective>
