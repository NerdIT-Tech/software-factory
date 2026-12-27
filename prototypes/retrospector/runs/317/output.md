<retrospective>
{
  "summary": "The factory built a one-commit fix that merged with no review findings and no fix commits. A person corrected the Spec once, adding the eighth message that the specifier had dropped.",
  "grades": {
    "scoping": {
      "value": "mixed",
      "reason": "The first Spec listed seven messages and left out `Your org is out of usage`, though the CLI start list named it. A person added it before queuing the implementer.",
      "evidence": ["issue/body-2.md", "issue/body-3.md", "issue/body-1.md"]
    },
    "implementation": {
      "value": "good",
      "reason": "One commit, no fix commits, and no person pushed a correction. The change passed typecheck and tests and merged.",
      "evidence": ["pr-320/commits.md", "pr-320/pull-request.md", "pr-320/diffstat.md"]
    },
    "review": {
      "value": "good",
      "reason": "The review reported no findings, and no later comment, commit, or failed check shows a miss.",
      "evidence": ["pr-320/review-6519459104.md", "pr-320/pull-request.md"]
    }
  },
  "codeGradeNotes": {
    "mergeRecommendation": "Not graded: no person's decision came before the shadow verdict showed.",
    "runCost": "Not graded: no Run records exist for this issue."
  },
  "keeps": [
    {
      "practice": "The Spec named the seam, a fail-first table test, and explicit negative cases, including a quoted message, setting messages, and an ordinary line.",
      "why": "The implementer built it in one pass, and the reviewer could check the line-start anchor against named cases. No rework was needed.",
      "evidence": ["issue/body-3.md", "pr-320/pull-request.md", "pr-320/review-6519459104.md"]
    },
    {
      "practice": "The implementer listed the choice the Spec left open (a limit name of up to three words) in its notes, and the pull request body reported the CI run it skipped.",
      "why": "The reviewer and the merging person could see the one judgment call and the one unverified step without reading the diff.",
      "evidence": ["pr-320/pull-request.md"]
    }
  ],
  "improvements": [],
  "seenAgain": [],
  "oneOffs": [
    {
      "text": "The specifier's Spec dropped the `Your org is out of usage` message. The note's table lacked it, but the note's own list of CLI message starts named it. A person added it at 05:10. I found no prompt or Skill cause that would repeat across issues, and the 0.4.4 and 0.4.10 changes already keep a person's edit and refuse a Spec edited after queuing.",
      "evidence": ["issue/body-1.md", "issue/body-2.md", "issue/body-3.md"]
    },
    {
      "text": "The implementer didn't load `software-factory:writing-standard`, though the prompt lists it under `requires` and step 5 says to load it before writing a commit message or notes. The publish job caught this and flagged it in the pull request body. I saw this once, and the prompt's wording is already explicit, so I name no cause.",
      "evidence": ["pr-320/pull-request.md", "base/prompts/implementer.md"]
    }
  ],
  "fixedSince": []
}
</retrospective>
