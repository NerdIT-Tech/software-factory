# Digest for issue #184: Check a promotion pull request against the Evidence rule

- Closed: 2026-12-23 23:49 as completed
- Kind: an issue without Stories. Leave no grade out.
- Factory pull requests: #198
- Factory base version at close: 0.3.0
- This issue is in the Factory base's own repository, so the content rule doesn't apply.
- Earlier Retrospectives on this issue: none

## Grades that code sets

- Merge recommendation: `not graded`, because no comparison was recorded.
- Run cost: `not graded`, because no Run records exist.

## Gaps

- No Run record exists for any run on this issue (they predate Run records), so turns, tokens, durations, and the base version of each stage are unknown.
- No merge comparison exists for the factory pull requests.

## Timeline (UTC)

| Time | Event | By |
| :- | :- | :- |
| 2026-12-20 01:20 | + `agent: candidate` | person (michaeldcanady) |
| 2026-12-20 03:18 | - `agent: candidate` | person (michaeldcanady-admin) |
| 2026-12-20 03:18 | + `agent: spec` | person (michaeldcanady-admin) |
| 2026-12-20 03:22 | + `agent: recovered` | factory (github-actions[bot]) |
| 2026-12-20 03:24 | + `agent: blocked` | factory (github-actions[bot]) |
| 2026-12-20 03:24 | - `agent: spec` | factory (github-actions[bot]) |
| 2026-12-20 03:24 | - `agent: recovered` | factory (github-actions[bot]) |
| 2026-12-20 20:32 | - `agent: blocked` | person (michaeldcanady-admin) |
| 2026-12-20 20:32 | + `agent: spec` | person (michaeldcanady-admin) |
| 2026-12-20 20:35 | - `agent: spec` | factory (github-actions[bot]) |
| 2026-12-20 20:35 | + `agent: candidate` | factory (github-actions[bot]) |
| 2026-12-21 04:22 | - `agent: candidate` | person (michaeldcanady-admin) |
| 2026-12-21 04:22 | + `agent: implement` | person (michaeldcanady-admin) |
| 2026-12-21 04:23 | - `agent: implement` | factory (github-actions[bot]) |
| 2026-12-21 04:23 | + `agent: in progress` | factory (github-actions[bot]) |
| 2026-12-21 04:24 | - `agent: in progress` | factory (github-actions[bot]) |
| 2026-12-21 04:24 | + `agent: blocked` | factory (github-actions[bot]) |
| 2026-12-21 04:25 | - `agent: blocked` | person (michaeldcanady-admin) |
| 2026-12-21 04:25 | + `agent: spec` | person (michaeldcanady-admin) |
| 2026-12-21 04:29 | - `agent: spec` | factory (github-actions[bot]) |
| 2026-12-21 04:29 | + `agent: candidate` | factory (github-actions[bot]) |
| 2026-12-21 04:29 | - `agent: candidate` | person (michaeldcanady-admin) |
| 2026-12-21 04:29 | + `agent: implement` | person (michaeldcanady-admin) |
| 2026-12-21 04:30 | - `agent: implement` | factory (github-actions[bot]) |
| 2026-12-21 04:30 | + `agent: in progress` | factory (github-actions[bot]) |
| 2026-12-21 04:31 | PR #198: commit fe31a43 | factory |
| 2026-12-21 04:32 | + `agent: pr open` | factory (github-actions[bot]) |
| 2026-12-21 04:32 | - `agent: in progress` | factory (github-actions[bot]) |
| 2026-12-21 04:34 | PR #198: review of fe31a43 | factory (github-actions[bot]) |
| 2026-12-21 04:36 | PR #198: labeled agent: needs human | factory (github-actions[bot]) |
| 2026-12-23 03:48 | PR #198: renamed from "feat(closeout): check a promotion pull request against the Evidence rule" to "feat(closeout): record the pull request, merge time, and Evidence, and read the records" | person (michaeldcanady) |
| 2026-12-23 03:48 | PR #198: commit d117597 | person (michaeldcanady) |
| 2026-12-23 03:51 | PR #198: review of d117597 | factory (github-actions[bot]) |
| 2026-12-23 03:52 | PR #198: commit 1084d0d | factory |
| 2026-12-23 03:53 | PR #198: review of 1084d0d | person (michaeldcanady) |
| 2026-12-23 03:54 | PR #198: review of 1084d0d | factory (github-actions[bot]) |
| 2026-12-23 03:56 | PR #198: commit fe23ed7 | person (michaeldcanady) |
| 2026-12-23 03:58 | PR #198: review of fe23ed7 | factory (github-actions[bot]) |
| 2026-12-23 23:48 | PR #198: merged  | person (michaeldcanady-admin) |
| 2026-12-23 23:49 | issue closed | person (michaeldcanady-admin) |
| 2026-12-23 23:49 | - `agent: pr open` | factory (github-actions[bot]) |

## Run records

None. See "Gaps".

## Existing Improvements

- https://github.com/NerdIT-Tech/software-factory/issues/9001 (base, open): A retry after a usage limit fails again before the limit resets. Text: `improvements/1.md`
- https://github.com/NerdIT-Tech/software-factory/issues/9002 (base, closed as not planned): Let the reviewer approve a pull request with only nits. Text: `improvements/2.md`

## Evidence files

- `issue/body-1.md`: issue body, version 1 of 3, 2026-12-20 20:35, by michaeldcanady
- `issue/body-2.md`: issue body, version 2 of 3, 2026-12-20 20:35, by github-actions
- `issue/body-3.md`: issue body, version 3 of 3, 2026-12-21 04:29, by github-actions (the body at close)
- `issue/comment-7879667808.md`: comment, 2026-12-20 03:22, factory (github-actions[bot])
- `issue/comment-7879690100.md`: comment, 2026-12-20 03:24, factory (github-actions[bot])
- `issue/comment-7894088979.md`: comment, 2026-12-20 20:35, factory (github-actions[bot])
- `issue/comment-7901519432.md`: comment, 2026-12-21 04:24, factory (github-actions[bot])
- `issue/comment-7901595641.md`: comment, 2026-12-21 04:29, factory (github-actions[bot])
- `pr-198/pull-request.md`: pull request #198: title and body at close
- `pr-198/diffstat.md`: pull request #198: diffstat
- `pr-198/commits.md`: pull request #198: 4 commits
- `pr-198/review-6434880862.md`: pull request #198: review of fe31a43, 2026-12-21 04:34, factory (github-actions[bot])
- `pr-198/review-6472899134.md`: pull request #198: review of d117597, 2026-12-23 03:51, factory (github-actions[bot])
- `pr-198/review-6472922926.md`: pull request #198: review of 1084d0d, 2026-12-23 03:53, person (michaeldcanady)
- `pr-198/review-6472931197.md`: pull request #198: review of 1084d0d, 2026-12-23 03:54, factory (github-actions[bot])
- `pr-198/review-6472956269.md`: pull request #198: review of fe23ed7, 2026-12-23 03:58, factory (github-actions[bot])
- `pr-198/comment-7901710445.md`: pull request #198: comment, 2026-12-21 04:36, factory (github-actions[bot])
- `pr-198/comment-7978495359.md`: pull request #198: comment, 2026-12-23 03:53, factory (github-actions[bot])
- `improvements/1.md`: existing Improvement (base, open): A retry after a usage limit fails again before the limit resets
- `improvements/2.md`: existing Improvement (base, closed as not planned): Let the reviewer approve a pull request with only nits

The base's own files are under `base/`, and the Repository config is under `config/`:

- `config/.factory/config.ts`
- `base/CHANGELOG.md`
- `base/prompts/addresser.md`
- `base/prompts/implementer.md`
- `base/prompts/reviewer.md`
- `base/prompts/spec-templates/bug.md`
- `base/prompts/spec-templates/full.md`
- `base/prompts/spec-templates/story.md`
- `base/prompts/specifier.md`
- `base/skills/review-change/SKILL.md`
- `base/skills/review-change/references/door.md`
- `base/skills/review-change/references/findings.md`
- `base/skills/review-change/references/smells.md`
- `base/skills/review-change/references/spec.md`
- `base/skills/review-change/references/standards.md`
- `base/skills/write-spec/SKILL.md`
- `base/skills/write-spec/references/research.md`
- `base/skills/write-spec/references/scope.md`
- `base/skills/write-spec/references/seams.md`
- `base/skills/write-spec/references/state-changing.md`
- `base/skills/write-spec/references/writing.md`
- `base/skills/writing-standard/SKILL.md`
- `base/skills/writing-standard/references/forms.md`
- `base/skills/writing-standard/references/rules.md`
