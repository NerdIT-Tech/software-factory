# Digest for issue #317: Recognize every usage-limit message of the pinned CLI

- Closed: 2026-12-27 05:42 as completed
- Kind: an issue without Stories. Leave no grade out.
- Factory pull requests: #320
- Factory base version at close: 0.4.10
- This issue is in the Factory base's own repository, so the content rule doesn't apply.
- Earlier Retrospectives on this issue: none

## Grades that code sets

- Merge recommendation: `not graded`, because the comparison is `no-verdict`: no person's decision came before the shadow verdict showed.
- Run cost: `not graded`, because no Run records exist.

## Gaps

- No Run record exists for any run on this issue (they predate Run records), so turns, tokens, durations, and the base version of each stage are unknown.

## Timeline (UTC)

| Time | Event | By |
| :- | :- | :- |
| 2026-12-27 04:40 | + `agent: spec` | person (michaeldcanady) |
| 2026-12-27 04:42 | + `agent: candidate` | factory (github-actions[bot]) |
| 2026-12-27 04:42 | - `agent: spec` | factory (github-actions[bot]) |
| 2026-12-27 05:21 | + `agent: implement` | person (michaeldcanady) |
| 2026-12-27 05:22 | - `agent: implement` | factory (github-actions[bot]) |
| 2026-12-27 05:22 | + `agent: in progress` | factory (github-actions[bot]) |
| 2026-12-27 05:25 | PR #320: commit feb3fa5 | factory |
| 2026-12-27 05:26 | + `agent: pr open` | factory (github-actions[bot]) |
| 2026-12-27 05:26 | - `agent: in progress` | factory (github-actions[bot]) |
| 2026-12-27 05:34 | PR #320: review of feb3fa5 | factory (github-actions[bot]) |
| 2026-12-27 05:42 | PR #320: merged  | person (michaeldcanady-admin) |
| 2026-12-27 05:42 | issue closed | person (michaeldcanady-admin) |
| 2026-12-27 05:43 | - `agent: candidate` | factory (github-actions[bot]) |
| 2026-12-27 05:43 | - `agent: pr open` | factory (github-actions[bot]) |

## Run records

None. See "Gaps".

## Existing Improvements

None.

## Evidence files

- `issue/body-1.md`: issue body, version 1 of 3, 2026-12-27 04:42, by michaeldcanady
- `issue/body-2.md`: issue body, version 2 of 3, 2026-12-27 04:42, by github-actions
- `issue/body-3.md`: issue body, version 3 of 3, 2026-12-27 05:10, by michaeldcanady (the body at close)
- `issue/comment-8112118207.md`: comment, 2026-12-27 04:42, factory (github-actions[bot])
- `pr-320/pull-request.md`: pull request #320: title and body at close
- `pr-320/diffstat.md`: pull request #320: diffstat
- `pr-320/commits.md`: pull request #320: 1 commits
- `pr-320/review-6519459104.md`: pull request #320: review of feb3fa5, 2026-12-27 05:34, factory (github-actions[bot])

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
