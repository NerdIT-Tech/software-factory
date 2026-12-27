<!-- factory-retrospective -->
<!-- factory-grades:v1 {"rubric":1,"grades":{"scoping":"mixed","implementation":"good","review":"good","mergeRecommendation":"not graded","runCost":"not graded"}} -->
<!-- factory-run {"role":"retrospector","turns":12,"maxTurns":40,"stop":"success","durationMs":21986} -->

The factory built a one-commit fix that merged with no review findings and no fix commits. A person corrected the Spec once, adding the eighth message that the specifier had dropped.

| Grade | Value | Why | Evidence |
| :- | :- | :- | :- |
| Scoping | **mixed** | The first Spec listed seven messages and left out `Your org is out of usage`, though the CLI start list named it. A person added it before queuing the implementer. | [body-2](https://github.com/NerdIT-Tech/software-factory/issues/317), [body-3](https://github.com/NerdIT-Tech/software-factory/issues/317), [body-1](https://github.com/NerdIT-Tech/software-factory/issues/317) |
| Implementation | **good** | One commit, no fix commits, and no person pushed a correction. The change passed typecheck and tests and merged. | [pr-320/commits](https://github.com/NerdIT-Tech/software-factory/pull/320/commits), [pr-320/pull-request](https://github.com/NerdIT-Tech/software-factory/pull/320), [pr-320/diffstat](https://github.com/NerdIT-Tech/software-factory/pull/320/files) |
| Review | **good** | The review reported no findings, and no later comment, commit, or failed check shows a miss. | [pr-320/review-6519459104](https://github.com/NerdIT-Tech/software-factory/pull/320#pullrequestreview-6519459104), [pr-320/pull-request](https://github.com/NerdIT-Tech/software-factory/pull/320) |
| Merge recommendation | **not graded** | Code: the comparison is `no-verdict`: no person's decision came before the shadow verdict showed. | [comparison](https://github.com/NerdIT-Tech/software-factory/pull/320#issuecomment-8113109433) |
| Run cost | **not graded** | Code: no Run records exist. | |

Grades are as known when the issue closed. A `good` Review grade means no known miss.

## Keeps

- **The Spec named the seam, a fail-first table test, and explicit negative cases, including a quoted message, setting messages, and an ordinary line.** The implementer built it in one pass, and the reviewer could check the line-start anchor against named cases. No rework was needed. ([body-3](https://github.com/NerdIT-Tech/software-factory/issues/317), [pr-320/pull-request](https://github.com/NerdIT-Tech/software-factory/pull/320), [pr-320/review-6519459104](https://github.com/NerdIT-Tech/software-factory/pull/320#pullrequestreview-6519459104))
- **The implementer listed the choice the Spec left open (a limit name of up to three words) in its notes, and the pull request body reported the CI run it skipped.** The reviewer and the merging person could see the one judgment call and the one unverified step without reading the diff. ([pr-320/pull-request](https://github.com/NerdIT-Tech/software-factory/pull/320))

## One-offs

- The specifier's Spec dropped the `Your org is out of usage` message. The note's table lacked it, but the note's own list of CLI message starts named it. A person added it at 05:10. I found no prompt or Skill cause that would repeat across issues, and the 0.4.4 and 0.4.10 changes already keep a person's edit and refuse a Spec edited after queuing. ([body-1](https://github.com/NerdIT-Tech/software-factory/issues/317), [body-2](https://github.com/NerdIT-Tech/software-factory/issues/317), [body-3](https://github.com/NerdIT-Tech/software-factory/issues/317))
- The implementer didn't load `software-factory:writing-standard`, though the prompt lists it under `requires` and step 5 says to load it before writing a commit message or notes. The publish job caught this and flagged it in the pull request body. I saw this once, and the prompt's wording is already explicit, so I name no cause. ([pr-320/pull-request](https://github.com/NerdIT-Tech/software-factory/pull/320), `base/prompts/implementer.md`)
