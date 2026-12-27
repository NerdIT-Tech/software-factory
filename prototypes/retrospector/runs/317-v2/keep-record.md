<!-- factory-retrospective -->
<!-- factory-grades:v1 {"rubric":1,"grades":{"scoping":"mixed","implementation":"good","review":"good","mergeRecommendation":"not graded","runCost":"not graded"}} -->
<!-- factory-run {"role":"retrospector","turns":15,"maxTurns":40,"stop":"success","durationMs":22911} -->

The factory built a small bug fix correctly and the review found nothing wrong. The only correction was a person's edit to the Spec before implementation, which added a message the specifier had dropped.

| Grade | Value | Why | Evidence |
| :- | :- | :- | :- |
| Scoping | **mixed** | A person edited the Spec before the implement label to add the eighth message, "Your org is out of usage", which the specifier had left out. | [body-2](https://github.com/NerdIT-Tech/software-factory/issues/317), [body-3](https://github.com/NerdIT-Tech/software-factory/issues/317), [body-1](https://github.com/NerdIT-Tech/software-factory/issues/317) |
| Implementation | **good** | One commit built the Spec as written. The review found nothing, and no person pushed a correction before the merge. | [pr-320/commits](https://github.com/NerdIT-Tech/software-factory/pull/320/commits), [pr-320/review-6519459104](https://github.com/NerdIT-Tech/software-factory/pull/320#pullrequestreview-6519459104), [pr-320/pull-request](https://github.com/NerdIT-Tech/software-factory/pull/320) |
| Review | **good** | The review reported no findings, and the evidence shows no later miss or rejected finding. The person merged the pull request 8 minutes after the review. | [pr-320/review-6519459104](https://github.com/NerdIT-Tech/software-factory/pull/320#pullrequestreview-6519459104) |
| Merge recommendation | **not graded** | Code: the comparison is `no-verdict`: no person's decision came before the shadow verdict showed. | [comparison](https://github.com/NerdIT-Tech/software-factory/pull/320#issuecomment-8113109433) |
| Run cost | **not graded** | Code: no Run records exist. | |

Grades are as known when the issue closed. A `good` Review grade means no known miss.

## Seen again

- https://github.com/NerdIT-Tech/software-factory/issues/161: Pull request #320 opened with a line saying the implementer didn't load `software-factory:writing-standard`, which its Role contract requires. The run still produced a pull request instead of failing, so a person had to notice the line and decide what to do.

## One-offs

- The first Spec left out "Your org is out of usage", although the original note listed it among the CLI's message starts. A person added it to the Problem statement, the Solution list, and the acceptance criteria before starting the implementer. I found no prompt or Skill cause that I checked, so this stays a one-off. ([body-2](https://github.com/NerdIT-Tech/software-factory/issues/317), [body-3](https://github.com/NerdIT-Tech/software-factory/issues/317), [body-1](https://github.com/NerdIT-Tech/software-factory/issues/317))
