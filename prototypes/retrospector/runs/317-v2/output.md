<retrospective>
{
  "summary": "The factory built a small bug fix correctly and the review found nothing wrong. The only correction was a person's edit to the Spec before implementation, which added a message the specifier had dropped.",
  "grades": {
    "scoping": {
      "value": "mixed",
      "reason": "A person edited the Spec before the implement label to add the eighth message, \"Your org is out of usage\", which the specifier had left out.",
      "evidence": ["issue/body-2.md", "issue/body-3.md", "issue/body-1.md"]
    },
    "implementation": {
      "value": "good",
      "reason": "One commit built the Spec as written. The review found nothing, and no person pushed a correction before the merge.",
      "evidence": ["pr-320/commits.md", "pr-320/review-6519459104.md", "pr-320/pull-request.md"]
    },
    "review": {
      "value": "good",
      "reason": "The review reported no findings, and the evidence shows no later miss or rejected finding. The person merged the pull request 8 minutes after the review.",
      "evidence": ["pr-320/review-6519459104.md"]
    }
  },
  "codeGradeNotes": {},
  "keeps": [],
  "improvements": [],
  "seenAgain": [
    {
      "url": "https://github.com/NerdIT-Tech/software-factory/issues/161",
      "adds": "Pull request #320 opened with a line saying the implementer didn't load `software-factory:writing-standard`, which its Role contract requires. The run still produced a pull request instead of failing, so a person had to notice the line and decide what to do.",
      "evidence": ["pr-320/pull-request.md"]
    }
  ],
  "oneOffs": [
    {
      "text": "The first Spec left out \"Your org is out of usage\", although the original note listed it among the CLI's message starts. A person added it to the Problem statement, the Solution list, and the acceptance criteria before starting the implementer. I found no prompt or Skill cause that I checked, so this stays a one-off.",
      "evidence": ["issue/body-2.md", "issue/body-3.md", "issue/body-1.md"]
    }
  ],
  "fixedSince": []
}
</retrospective>
