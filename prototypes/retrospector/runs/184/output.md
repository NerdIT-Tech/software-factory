<retrospective>
{
  "summary": "The first Spec asked for the promotion check but relied on a comparison record that lacked the fields it needed, so the implementer stopped and the specifier replaced the Spec with a prerequisite. The second Spec then built cleanly, but the issue title was stale, which stalled the addresser, and a person pushed two commits to fix review findings.",
  "grades": {
    "scoping": {
      "value": "poor",
      "reason": "The first Spec depended on record fields that didn't exist, the implementer stopped with SPEC_GAP, and the Spec was replaced by a different one for the prerequisite.",
      "evidence": ["issue/body-2.md", "issue/comment-7901519432.md", "issue/body-3.md"],
      "explainedBy": "improvement 1"
    },
    "implementation": {
      "value": "poor",
      "reason": "The addresser fixed the mergedAt finding, but a person pushed d117597 and fe23ed7 to fix a duplication nit and a type-assertion nit, and renamed the pull request.",
      "evidence": ["pr-198/commits.md", "pr-198/comment-7901710445.md", "pr-198/review-6472922926.md"],
      "explainedBy": "oneOff 1"
    },
    "review": {
      "value": "mixed",
      "reason": "The first review missed that a merged pull request with no merge time recorded null, which looked like a close without a merge. The second review caught it. No finding was rejected as wrong.",
      "evidence": ["pr-198/review-6434880862.md", "pr-198/review-6472899134.md"]
    }
  },
  "codeGradeNotes": {
    "mergeRecommendation": "Not graded: no merge comparison was recorded for pull request #198.",
    "runCost": "Not graded: no Run records exist for this issue."
  },
  "keeps": [
    {
      "practice": "After a SPEC_GAP stop, the specifier replaced the Spec with the prerequisite change and opened a separate Spec for the original work, which waits on this issue.",
      "why": "It turned a dead end into one mergeable pull request. It also kept the original promotion check from being built on an invented second record.",
      "evidence": ["issue/comment-7901595641.md", "issue/body-3.md"]
    },
    {
      "practice": "The reviewer checked the pull request against the Spec's 'Out of scope' section and against R-FACTORY-008, and caught a fail-open record on the second pass.",
      "why": "It caught a title that claimed out-of-scope work. It also caught a merged pull request with no merge time recorded as null, which a later check couldn't tell apart from a close without a merge.",
      "evidence": ["pr-198/review-6434880862.md", "pr-198/review-6472899134.md"]
    }
  ],
  "improvements": [
    {
      "target": "base",
      "title": "write-spec defers checking that a Blocker's record has the fields the Spec reads",
      "problem": "The first Spec for this issue told the implementer to 'read the record when you build this' and to stop if the fields were missing. The fields were missing, so the implementer stopped with SPEC_GAP. A person had to relabel the issue, and the specifier had to rewrite the Spec as a prerequisite. This cost a full spec, implement and block cycle.",
      "cause": "references/research.md tells the specifier to read the code the issue names. It doesn't tell it to confirm that each record, field or read that the Spec depends on already exists in code. The Spec's 'Further notes' may defer that check to the implementer, who can only stop.",
      "change": "Add a step to references/research.md. For each existing record, field or read that the Spec's 'Depends on' relies on, open the code and confirm it holds what the Spec needs, even when an open Blocker owns it. If it doesn't, make the prerequisite change the first Spec and the dependent work a later Spec. Forbid 'read it when you build' deferrals for facts the specifier can check on disk.",
      "paths": [
        "base/skills/write-spec/references/research.md",
        "base/skills/write-spec/references/scope.md",
        "base/prompts/implementer.md"
      ],
      "evidence": ["issue/body-2.md", "issue/comment-7901519432.md", "issue/body-3.md"]
    },
    {
      "target": "base",
      "title": "A replaced Spec leaves the issue title and pull request title stale, and the addresser can't fix a title finding",
      "problem": "The second Spec changed the issue's subject to the prerequisite change, but the pull request opened under the old issue title. The reviewer correctly flagged the title as claiming out-of-scope work. The addresser had to decline, because editing a pull request is forbidden, so the pull request went to a person.",
      "cause": "references/scope.md says the first Spec replaces the issue but doesn't say to retitle it. The specifier prompt has no output for a title. The addresser prompt forbids pull request edits and has no route for a finding that only needs a title change. The title therefore keeps the original note's subject.",
      "change": "Let the specifier output a title when the first Spec changes the issue's subject, and have the factory apply it to the issue. Or have the publish step take the pull request title from the Spec or the implementer's notes. Also have the reviewer and addresser treat a title-only finding as a person's task without stopping the review loop.",
      "paths": [
        "base/skills/write-spec/references/scope.md",
        "base/prompts/specifier.md",
        "base/prompts/addresser.md"
      ],
      "evidence": [
        "pr-198/review-6434880862.md",
        "pr-198/comment-7901710445.md",
        "issue/body-3.md"
      ]
    }
  ],
  "seenAgain": [],
  "oneOffs": [
    {
      "text": "A person pushed d117597 and fe23ed7 for two nits (a duplicated schema, and a type assertion). The addresser's note names only the title as a finding, so the evidence doesn't show why it didn't take the nits. The cause is not visible, so this stays a one-off.",
      "evidence": [
        "pr-198/commits.md",
        "pr-198/comment-7901710445.md",
        "pr-198/review-6472922926.md"
      ]
    },
    {
      "text": "The specifier failed twice on the account's 5-hour usage limit, so the issue sat in Blocked for about 17 hours until a person relabeled it. This is a limit outage, not a prompt or code cause.",
      "evidence": ["issue/comment-7879667808.md", "issue/comment-7879690100.md"]
    },
    {
      "text": "The specifier's note says #185 waits for this issue but that the factory added no links for it. A person had to decide whether #185 should also wait for the new spec.",
      "evidence": ["issue/comment-7901595641.md"]
    }
  ],
  "fixedSince": []
}
</retrospective>
