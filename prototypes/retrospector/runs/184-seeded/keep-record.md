<!-- factory-retrospective -->
<!-- factory-grades:v1 {"rubric":1,"grades":{"scoping":"poor","implementation":"poor","review":"mixed","mergeRecommendation":"not graded","runCost":"not graded"}} -->
<!-- factory-run {"role":"retrospector","turns":29,"maxTurns":40,"stop":"success","durationMs":58471} -->

The factory built the second Spec correctly and its review loop caught a real fail-open bug before the merge. The first Spec asked for work that depended on a record the code didn't have, so the implementer stopped and the Spec was replaced.

| Grade | Value | Why | Evidence |
| :- | :- | :- | :- |
| Scoping | **poor** | The first Spec depended on record fields that the code lacked, so the implementer stopped with SPEC_GAP and a new Spec replaced it. | [body-2](https://github.com/NerdIT-Tech/software-factory/issues/184), [body-3](https://github.com/NerdIT-Tech/software-factory/issues/184), [comment-7901519432](https://github.com/NerdIT-Tech/software-factory/issues/184#issuecomment-7901519432) |
| Implementation | **poor** | The factory fixed the fail-open bug itself, but a person pushed two commits and a rename to correct review findings. | [pr-198/commits](https://github.com/NerdIT-Tech/software-factory/pull/198/commits), [pr-198/comment-7901710445](https://github.com/NerdIT-Tech/software-factory/pull/198#issuecomment-7901710445), [pr-198/review-6472922926](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472922926) |
| Review | **mixed** | The first review missed the `mergedAt ?? null` fail-open case, and a later review caught it on a line that hadn't changed. | [pr-198/review-6434880862](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6434880862), [pr-198/review-6472899134](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472899134) |
| Merge recommendation | **not graded** | Code: no comparison was recorded. |  |
| Run cost | **not graded** | Code: no Run records exist. | |

Grades are as known when the issue closed. A `good` Review grade means no known miss.

## Keeps

- **The implementer stopped with SPEC_GAP and named the missing record fields instead of inventing a second record.** The stop kept an unapproved record format out of the base. It also gave the specifier a precise gap to write the replacement Spec from. ([comment-7901519432](https://github.com/NerdIT-Tech/software-factory/issues/184#issuecomment-7901519432), [body-3](https://github.com/NerdIT-Tech/software-factory/issues/184))
- **The reviewer re-reviewed every pushed commit and cited the rule behind each finding, `R-FACTORY-008`.** The second review caught a merged pull request with no merge time that was recorded as closed without a merge. That would have let a later promotion check pass instead of failing closed. ([pr-198/review-6472899134](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472899134), [pr-198/review-6472931197](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472931197))
- **The pull request body lists the choices the Spec left open and the criterion that wasn't delivered.** The person could see each decision the implementer made and why the `ci` criterion was open, without reading the diff first. ([pr-198/pull-request](https://github.com/NerdIT-Tech/software-factory/pull/198))

## Improvements

1. #NEW1 The specifier doesn't check that the data a Spec reads exists in the code (base)
2. #NEW2 A pull request keeps the title of a replaced Spec, and the addresser can't fix a title finding (base)

## Seen again

- https://github.com/NerdIT-Tech/software-factory/issues/9001: The specifier hit a usage limit that reset at 4:10am. The factory retried two minutes later and hit the same limit. The issue went to Blocked, and a person unblocked it about 17 hours later.

## One-offs

- A person pushed two commits (d117597 and fe23ed7) to fix two nits: the duplicated schema, and the type assertion. The first addresser round received only the title finding and declined. I couldn't confirm from the evidence why the nits didn't reach the addresser, so I found no systemic cause. ([pr-198/commits](https://github.com/NerdIT-Tech/software-factory/pull/198/commits), [pr-198/comment-7901710445](https://github.com/NerdIT-Tech/software-factory/pull/198#issuecomment-7901710445), [pr-198/review-6472922926](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472922926), [pr-198/review-6472931197](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472931197))
