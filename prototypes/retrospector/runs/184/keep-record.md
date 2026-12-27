<!-- factory-retrospective -->
<!-- factory-grades:v1 {"rubric":1,"grades":{"scoping":"poor","implementation":"poor","review":"mixed","mergeRecommendation":"not graded","runCost":"not graded"}} -->
<!-- factory-run {"role":"retrospector","turns":27,"maxTurns":40,"stop":"success","durationMs":59404} -->

The first Spec asked for the promotion check but relied on a comparison record that lacked the fields it needed, so the implementer stopped and the specifier replaced the Spec with a prerequisite. The second Spec then built cleanly, but the issue title was stale, which stalled the addresser, and a person pushed two commits to fix review findings.

| Grade | Value | Why | Evidence |
| :- | :- | :- | :- |
| Scoping | **poor** | The first Spec depended on record fields that didn't exist, the implementer stopped with SPEC_GAP, and the Spec was replaced by a different one for the prerequisite. | [body-2](https://github.com/NerdIT-Tech/software-factory/issues/184), [comment-7901519432](https://github.com/NerdIT-Tech/software-factory/issues/184#issuecomment-7901519432), [body-3](https://github.com/NerdIT-Tech/software-factory/issues/184) |
| Implementation | **poor** | The addresser fixed the mergedAt finding, but a person pushed d117597 and fe23ed7 to fix a duplication nit and a type-assertion nit, and renamed the pull request. | [pr-198/commits](https://github.com/NerdIT-Tech/software-factory/pull/198/commits), [pr-198/comment-7901710445](https://github.com/NerdIT-Tech/software-factory/pull/198#issuecomment-7901710445), [pr-198/review-6472922926](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472922926) |
| Review | **mixed** | The first review missed that a merged pull request with no merge time recorded null, which looked like a close without a merge. The second review caught it. No finding was rejected as wrong. | [pr-198/review-6434880862](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6434880862), [pr-198/review-6472899134](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472899134) |
| Merge recommendation | **not graded** | Code: no comparison was recorded. |  |
| Run cost | **not graded** | Code: no Run records exist. | |

Grades are as known when the issue closed. A `good` Review grade means no known miss.

## Keeps

- **After a SPEC_GAP stop, the specifier replaced the Spec with the prerequisite change and opened a separate Spec for the original work, which waits on this issue.** It turned a dead end into one mergeable pull request. It also kept the original promotion check from being built on an invented second record. ([comment-7901595641](https://github.com/NerdIT-Tech/software-factory/issues/184#issuecomment-7901595641), [body-3](https://github.com/NerdIT-Tech/software-factory/issues/184))
- **The reviewer checked the pull request against the Spec's 'Out of scope' section and against R-FACTORY-008, and caught a fail-open record on the second pass.** It caught a title that claimed out-of-scope work. It also caught a merged pull request with no merge time recorded as null, which a later check couldn't tell apart from a close without a merge. ([pr-198/review-6434880862](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6434880862), [pr-198/review-6472899134](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472899134))

## Improvements

1. #NEW1 write-spec defers checking that a Blocker's record has the fields the Spec reads (base)
2. #NEW2 A replaced Spec leaves the issue title and pull request title stale, and the addresser can't fix a title finding (base)

## One-offs

- A person pushed d117597 and fe23ed7 for two nits (a duplicated schema, and a type assertion). The addresser's note names only the title as a finding, so the evidence doesn't show why it didn't take the nits. The cause is not visible, so this stays a one-off. ([pr-198/commits](https://github.com/NerdIT-Tech/software-factory/pull/198/commits), [pr-198/comment-7901710445](https://github.com/NerdIT-Tech/software-factory/pull/198#issuecomment-7901710445), [pr-198/review-6472922926](https://github.com/NerdIT-Tech/software-factory/pull/198#pullrequestreview-6472922926))
- The specifier failed twice on the account's 5-hour usage limit, so the issue sat in Blocked for about 17 hours until a person relabeled it. This is a limit outage, not a prompt or code cause. ([comment-7879667808](https://github.com/NerdIT-Tech/software-factory/issues/184#issuecomment-7879667808), [comment-7879690100](https://github.com/NerdIT-Tech/software-factory/issues/184#issuecomment-7879690100))
- The specifier's note says #185 waits for this issue but that the factory added no links for it. A person had to decide whether #185 should also wait for the new spec. ([comment-7901595641](https://github.com/NerdIT-Tech/software-factory/issues/184#issuecomment-7901595641))
