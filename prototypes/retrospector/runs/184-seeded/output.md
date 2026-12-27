<retrospective>
{
  "summary": "The factory built the second Spec correctly and its review loop caught a real fail-open bug before the merge. The first Spec asked for work that depended on a record the code didn't have, so the implementer stopped and the Spec was replaced.",
  "grades": {
    "scoping": {
      "value": "poor",
      "reason": "The first Spec depended on record fields that the code lacked, so the implementer stopped with SPEC_GAP and a new Spec replaced it.",
      "evidence": ["issue/body-2.md", "issue/body-3.md", "issue/comment-7901519432.md"],
      "explainedBy": "improvement 1"
    },
    "implementation": {
      "value": "poor",
      "reason": "The factory fixed the fail-open bug itself, but a person pushed two commits and a rename to correct review findings.",
      "evidence": ["pr-198/commits.md", "pr-198/comment-7901710445.md", "pr-198/review-6472922926.md"],
      "explainedBy": "oneOff 1"
    },
    "review": {
      "value": "mixed",
      "reason": "The first review missed the `mergedAt ?? null` fail-open case, and a later review caught it on a line that hadn't changed.",
      "evidence": ["pr-198/review-6434880862.md", "pr-198/review-6472899134.md"]
    }
  },
  "codeGradeNotes": {
    "mergeRecommendation": "Not graded: no comparison was recorded for the pull request.",
    "runCost": "Not graded: no Run records exist for this issue."
  },
  "keeps": [
    {
      "practice": "The implementer stopped with SPEC_GAP and named the missing record fields instead of inventing a second record.",
      "why": "The stop kept an unapproved record format out of the base. It also gave the specifier a precise gap to write the replacement Spec from.",
      "evidence": ["issue/comment-7901519432.md", "issue/body-3.md"]
    },
    {
      "practice": "The reviewer re-reviewed every pushed commit and cited the rule behind each finding, `R-FACTORY-008`.",
      "why": "The second review caught a merged pull request with no merge time that was recorded as closed without a merge. That would have let a later promotion check pass instead of failing closed.",
      "evidence": ["pr-198/review-6472899134.md", "pr-198/review-6472931197.md"]
    },
    {
      "practice": "The pull request body lists the choices the Spec left open and the criterion that wasn't delivered.",
      "why": "The person could see each decision the implementer made and why the `ci` criterion was open, without reading the diff first.",
      "evidence": ["pr-198/pull-request.md"]
    }
  ],
  "improvements": [
    {
      "target": "base",
      "title": "The specifier doesn't check that the data a Spec reads exists in the code",
      "problem": "The first Spec for this issue built a check on a comparison record that lacked the merge time and the Evidence entries. The Spec said only that the record format \"isn't final\" and told the implementer to stop and report a gap. The implementer did stop, and the Spec had to be rewritten as a different Spec for a different scope.",
      "cause": "The write-spec research steps say to read the code the issue names, and they don't say to open each record or interface that the Spec's acceptance criteria read and confirm each needed field. The Spec's \"Depends on\" list is never checked against what the criteria need. The gap goes to the implementer, which can only stop.",
      "change": "Add a research step to `write-spec/references/research.md`. For each record, interface, or Blocker output that an acceptance criterion reads, open the code and confirm that each needed field exists. When a field is missing, write the Spec to add it, or declare a Blocker for the work that adds it. Don't leave the check to the implementer.",
      "paths": ["base/skills/write-spec/references/research.md", "base/skills/write-spec/references/scope.md", "base/prompts/implementer.md"],
      "evidence": ["issue/body-2.md", "issue/comment-7901519432.md", "issue/body-3.md"]
    },
    {
      "target": "base",
      "title": "A pull request keeps the title of a replaced Spec, and the addresser can't fix a title finding",
      "problem": "After the Spec was replaced, the pull request opened with the old issue title, which claimed the out-of-scope promotion check. The reviewer rightly raised it as a Spec finding. The addresser can't edit a pull request, so it pushed nothing and the pull request went to a person, who renamed it.",
      "cause": "The pull request title follows the issue title, which a replaced Spec doesn't update. The reviewer's Spec finding about the title is one that the addresser prompt forbids it to fix (\"Don't ... edit a pull request\"). Each such finding therefore costs a human round. I couldn't see the code that sets the title.",
      "change": "When the specifier replaces or narrows an issue's scope, the factory retitles the issue to match the new Spec, so the pull request opens with the right title. Alternatively, the publish job sets the pull request title from the Spec's problem statement.",
      "paths": ["base/prompts/addresser.md", "base/prompts/specifier.md"],
      "evidence": ["pr-198/pull-request.md", "pr-198/review-6434880862.md", "pr-198/comment-7901710445.md"]
    }
  ],
  "seenAgain": [
    {
      "url": "https://github.com/NerdIT-Tech/software-factory/issues/9001",
      "adds": "The specifier hit a usage limit that reset at 4:10am. The factory retried two minutes later and hit the same limit. The issue went to Blocked, and a person unblocked it about 17 hours later.",
      "evidence": ["issue/comment-7879667808.md", "issue/comment-7879690100.md"]
    }
  ],
  "oneOffs": [
    {
      "text": "A person pushed two commits (d117597 and fe23ed7) to fix two nits: the duplicated schema, and the type assertion. The first addresser round received only the title finding and declined. I couldn't confirm from the evidence why the nits didn't reach the addresser, so I found no systemic cause.",
      "evidence": ["pr-198/commits.md", "pr-198/comment-7901710445.md", "pr-198/review-6472922926.md", "pr-198/review-6472931197.md"]
    }
  ],
  "fixedSince": []
}
</retrospective>
