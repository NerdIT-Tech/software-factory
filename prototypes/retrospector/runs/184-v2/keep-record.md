<!-- factory-retrospective -->
<!-- factory-grades:v1 {"rubric":1,"grades":{"scoping":"poor","implementation":"mixed","review":"mixed","mergeRecommendation":"not graded","runCost":"not graded"}} -->
<!-- factory-run {"role":"retrospector","turns":32,"maxTurns":40,"stop":"success","durationMs":63618} -->

The factory built a good pull request from the replacement Spec, but the first Spec was unbuildable and the implementer stopped on it. A person also had to retitle the pull request, which the addresser can't do.

| Grade | Value | Why | Evidence |
| :- | :- | :- | :- |
| Scoping | **poor** | The first Spec asked for the promotion check but relied on a record with no merge time and no Evidence. The implementer stopped with SPEC_GAP, and the specifier replaced the Spec with a narrower one. | [body-2](https://github.com/NerdIT-Tech/software-factory/issues/184), [comment-7901519432](https://github.com/NerdIT-Tech/software-factory/issues/184#issuecomment-7901519432), [body-3](https://github.com/NerdIT-Tech/software-factory/issues/184) |
| Implementation | **mixed** | The factory fixed the one `should` finding itself (1084d0d). The two person commits changed only nits, so they don't count as corrections. | [pr-198/commits](https://github.com/NerdIT-Tech/software-factory/pull/198/commits), [pr-198/review-6472899134](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472899134), [pr-198/review-6472922926](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472922926), [pr-198/review-6472931197](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472931197) |
| Review | **mixed** | The first review missed the `should` finding on `mergedAt: null`. A later review reported it on a line the person's commit didn't change, and the factory fixed it before the merge. | [pr-198/review-6434880862](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6434880862), [pr-198/review-6472899134](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472899134) |
| Merge recommendation | **not graded** | Code: no comparison was recorded. |  |
| Run cost | **not graded** | Code: no Run records exist. | |

Grades are as known when the issue closed. A `good` Review grade means no known miss.

## Improvements

1. #NEW1 Make the specifier confirm that a Spec's inputs exist in code, and split out the missing piece (base)
2. #NEW2 Give a re-scoped Spec a way to correct the pull request title (base)
3. #NEW3 Recognize the '5-hour limit' usage-limit message (base)

## Seen again

- https://github.com/NerdIT-Tech/software-factory/issues/226: On this issue the specifier hit the limit twice in two minutes and went to Blocked. `spec/steps.ts` runs the specifier with no usage-limit check, although `specFetch` already honors a waiting label. The retry gap here was 2 minutes against a reset about 50 minutes away.

## One-offs

- The person's commits d117597 and fe23ed7 changed only nits (a schema derivation and a type assertion). They don't lower the implementation grade. ([pr-198/commits](https://github.com/NerdIT-Tech/software-factory/pull/198/commits), [pr-198/review-6472922926](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472922926), [pr-198/review-6472931197](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472931197))
