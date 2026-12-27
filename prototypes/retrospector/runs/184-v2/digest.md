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

None.

## Other open issues

People or the specifier filed these. Only the titles are here.

- https://github.com/NerdIT-Tech/software-factory/issues/87: The retrospector prompt and its output
- https://github.com/NerdIT-Tech/software-factory/issues/125: Workflow checklist: wake the implement queue and settle Parents (ci)
- https://github.com/NerdIT-Tech/software-factory/issues/227: Wake Parked issues after the usage limit resets
- https://github.com/NerdIT-Tech/software-factory/issues/88: The Retrospective ADR text and the stage Candidates
- https://github.com/NerdIT-Tech/software-factory/issues/78: Retrospectives: the factory reviews its own work
- https://github.com/NerdIT-Tech/software-factory/issues/91: What an Improvement filed in the public base may quote
- https://github.com/NerdIT-Tech/software-factory/issues/74: Let the implement gate accept `closed` and `schedule` events
- https://github.com/NerdIT-Tech/software-factory/issues/127: Add the `implement:settle` command
- https://github.com/NerdIT-Tech/software-factory/issues/226: Park an issue when the specifier hits a usage limit
- https://github.com/NerdIT-Tech/software-factory/issues/28: Build the specifier's scope rules from the Repository config's area table
- https://github.com/NerdIT-Tech/software-factory/issues/77: Drive production and tests through one job runner (cli)
- https://github.com/NerdIT-Tech/software-factory/issues/16: Drive production and tests through one job runner
- https://github.com/NerdIT-Tech/software-factory/issues/200: Keep multi-byte text intact in command output
- https://github.com/NerdIT-Tech/software-factory/issues/205: Make `spec:blocked` safe to run again
- https://github.com/NerdIT-Tech/software-factory/issues/201: Treat a Skill change as a change to the published surface
- https://github.com/NerdIT-Tech/software-factory/issues/21: Give pull-request labels and the Door one event applier (address)
- https://github.com/NerdIT-Tech/software-factory/issues/17: Give pull-request labels and the Door one event applier
- https://github.com/NerdIT-Tech/software-factory/issues/225: Park an issue when the implementer hits a usage limit
- https://github.com/NerdIT-Tech/software-factory/issues/161: Fail the implement job when a required Skill isn't loaded
- https://github.com/NerdIT-Tech/software-factory/issues/203: Read live labels in `address:publish` before the push
- https://github.com/NerdIT-Tech/software-factory/issues/202: Read live labels and rerun safely in `review:publish`
- https://github.com/NerdIT-Tech/software-factory/issues/204: Stop an issue body from closing its data frame
- https://github.com/NerdIT-Tech/software-factory/issues/72: Close settled Parents and give a Story its Parent's context (implement)
- https://github.com/NerdIT-Tech/software-factory/issues/102: The agent: candidate label disagrees with the glossary's Candidate
- https://github.com/NerdIT-Tech/software-factory/issues/192: Compare the shadow verdict with the person's decision in closeout (ci)
- https://github.com/NerdIT-Tech/software-factory/issues/121: Don't hand an agent a Spec whose files it may never edit (spec)
- https://github.com/NerdIT-Tech/software-factory/issues/219: Block merges on lint, dead code, coverage, mutation, and pins
- https://github.com/NerdIT-Tech/software-factory/issues/218: Add a dead-code check and remove dead exports
- https://github.com/NerdIT-Tech/software-factory/issues/211: Cover path policy, the lifecycle, and Issue type setup
- https://github.com/NerdIT-Tech/software-factory/issues/214: Cover review checks and door classification
- https://github.com/NerdIT-Tech/software-factory/issues/209: Check each pinned Skill against a stored content hash
- https://github.com/NerdIT-Tech/software-factory/issues/212: Cover the addresser's verdict and its actionable findings
- https://github.com/NerdIT-Tech/software-factory/issues/210: Add coverage and mutation commands with floors
- https://github.com/NerdIT-Tech/software-factory/issues/213: Read implementer signals only where the agent emits them
- https://github.com/NerdIT-Tech/software-factory/issues/217: Add type-aware lint and fix its findings
- https://github.com/NerdIT-Tech/software-factory/issues/185: Demote a Slice when a merge goes wrong
- https://github.com/NerdIT-Tech/software-factory/issues/224: Run one behavior suite against the fake host and the real host
- https://github.com/NerdIT-Tech/software-factory/issues/221: Recover from partial failures and changes during a run
- https://github.com/NerdIT-Tech/software-factory/issues/220: Run every deterministic job twice in one test
- https://github.com/NerdIT-Tech/software-factory/issues/216: Validate job artifacts and run every manifest job through the runner
- https://github.com/NerdIT-Tech/software-factory/issues/215: Raise the mutation floor to 85%
- https://github.com/NerdIT-Tech/software-factory/issues/208: Add safety clause IDs and rendered prompt snapshots
- https://github.com/NerdIT-Tech/software-factory/issues/207: Tie the review vocabulary and role settings to code
- https://github.com/NerdIT-Tech/software-factory/issues/206: Tie each prompt's signals and sample output to its parser
- https://github.com/NerdIT-Tech/software-factory/issues/189: feat(trust): enforce the Rung 1 gate before a job reads rungOf
- https://github.com/NerdIT-Tech/software-factory/issues/197: Check a promotion pull request against the Evidence rule (shared)
- https://github.com/NerdIT-Tech/software-factory/issues/27: Decide a Spec's scope once and record it in the issue
- https://github.com/NerdIT-Tech/software-factory/issues/165: Make the specifier prompt say when a Spec splits into Stories
- https://github.com/NerdIT-Tech/software-factory/issues/76: Decide a Spec's scope once and record it in the issue (implement)
- https://github.com/NerdIT-Tech/software-factory/issues/155: Test the tracked files so local untracked files don't fail npm test
- https://github.com/NerdIT-Tech/software-factory/issues/157: Don't re-run the addresser for a review that has only nits
- https://github.com/NerdIT-Tech/software-factory/issues/163: Make the Spec template state what a parsed input does where it doesn't apply
- https://github.com/NerdIT-Tech/software-factory/issues/160: Verify an external API call before the implement job starts
- https://github.com/NerdIT-Tech/software-factory/issues/159: Let a Spec mark an acceptance criterion that no diff can show
- https://github.com/NerdIT-Tech/software-factory/issues/158: Post the door reasons once instead of in every review
- https://github.com/NerdIT-Tech/software-factory/issues/152: Drop the scope suffix from a pull request title's subject (implement)
- https://github.com/NerdIT-Tech/software-factory/issues/31: Let a Repository config register Jobs for Slots, with load-time validation
- https://github.com/NerdIT-Tech/software-factory/issues/141: ADR process: status, landing order, and ids
- https://github.com/NerdIT-Tech/software-factory/issues/138: Skip factory workflow runs that a label event doesn't start
- https://github.com/NerdIT-Tech/software-factory/issues/137: Add a secret-free action trace to the run summary
- https://github.com/NerdIT-Tech/software-factory/issues/126: Skip Waiting issues and refuse Broken dependencies at claim (implement) (cli) (cli)
- https://github.com/NerdIT-Tech/software-factory/issues/111: Give the closeout Retrospective a Skill
- https://github.com/NerdIT-Tech/software-factory/issues/110: Let a Repository config supply its own Skills
- https://github.com/NerdIT-Tech/software-factory/issues/109: Lay out this repository as an ICM workspace
- https://github.com/NerdIT-Tech/software-factory/issues/30: Let a Repository config add Jobs at extension slots in a Flow
- https://github.com/NerdIT-Tech/software-factory/issues/33: Add Slot jobs to the spec workflow and check them
- https://github.com/NerdIT-Tech/software-factory/issues/32: Run a registered Job by name and test it against the fake host
- https://github.com/NerdIT-Tech/software-factory/issues/45: Issue relationship model for the factory
- https://github.com/NerdIT-Tech/software-factory/issues/73: Note relationships in the review and scope a Story's review (pr-review)
- https://github.com/NerdIT-Tech/software-factory/issues/26: Let a person approve a cross-cutting change instead of blocking it
- https://github.com/NerdIT-Tech/software-factory/issues/25: Split a multi-scope Spec by dependency and hold each part until its dependencies close
- https://github.com/NerdIT-Tech/software-factory/issues/19: Let the Job manifest own the job facts that the workflows repeat
- https://github.com/NerdIT-Tech/software-factory/issues/20: Gather path tiers, Spec scope, and human review into one change policy
- https://github.com/NerdIT-Tech/software-factory/issues/18: Run every Factory role through one role-run module
- https://github.com/NerdIT-Tech/software-factory/issues/13: Bring the spec, review, and address workflows to the rule and drop the baseline
- https://github.com/NerdIT-Tech/software-factory/issues/14: Tighten the workflow straitjacket: models only where thinking is needed
- https://github.com/NerdIT-Tech/software-factory/issues/12: Move the shell out of the implement workflow's agent, publish, and recover jobs
- https://github.com/NerdIT-Tech/software-factory/issues/10: Add org checks and a setup-factory action to CI
- https://github.com/NerdIT-Tech/software-factory/issues/11: Make the gate, claim, next, and closeout jobs idempotent and declarative
- https://github.com/NerdIT-Tech/software-factory/issues/36: Decompose
- https://github.com/NerdIT-Tech/software-factory/issues/35: Recursive self-improvement
- https://github.com/NerdIT-Tech/software-factory/issues/7: Describe each flow's job graph once
- https://github.com/NerdIT-Tech/software-factory/issues/6: Move the agent's commit handoff behind the host
- https://github.com/NerdIT-Tech/software-factory/issues/5: Ship the factory flows as reusable workflows
- https://github.com/NerdIT-Tech/software-factory/issues/1: Extract the Factory base from devcontainer-features and release v0.1.0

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

The base's own files are under `base/`, and the Repository config is under `config/`:

- `config/.factory/config.ts`
- `base/CHANGELOG.md`
- `base/address-review/actionable.ts`
- `base/address-review/jobs.ts`
- `base/address-review/rounds.ts`
- `base/address-review/verdict.ts`
- `base/cli.ts`
- `base/closeout/compare.ts`
- `base/closeout/jobs.ts`
- `base/contract.ts`
- `base/implement/guard.ts`
- `base/implement/jobs.ts`
- `base/implement/outcome.ts`
- `base/implement/pr-body.ts`
- `base/implement/queue.ts`
- `base/implement/refuse.ts`
- `base/pr-review/checks.ts`
- `base/pr-review/context.ts`
- `base/pr-review/diff.ts`
- `base/pr-review/door.ts`
- `base/pr-review/jobs.ts`
- `base/pr-review/render.ts`
- `base/pr-review/review-output.ts`
- `base/prompts/addresser.md`
- `base/prompts/implementer.md`
- `base/prompts/reviewer.md`
- `base/prompts/spec-templates/bug.md`
- `base/prompts/spec-templates/full.md`
- `base/prompts/spec-templates/story.md`
- `base/prompts/specifier.md`
- `base/run.ts`
- `base/setup/issue-types.ts`
- `base/setup/labels.ts`
- `base/shared/branch.ts`
- `base/shared/codeowners.ts`
- `base/shared/config.ts`
- `base/shared/ensure-labels.ts`
- `base/shared/env.ts`
- `base/shared/exec.ts`
- `base/shared/gh.ts`
- `base/shared/glob.ts`
- `base/shared/host.ts`
- `base/shared/identity.ts`
- `base/shared/issue.ts`
- `base/shared/labels.ts`
- `base/shared/lifecycle.ts`
- `base/shared/load-config.ts`
- `base/shared/manifest.ts`
- `base/shared/marker-comment.ts`
- `base/shared/permissions.ts`
- `base/shared/prompt.ts`
- `base/shared/protected.ts`
- `base/shared/real-host.ts`
- `base/shared/relationships.ts`
- `base/shared/role.ts`
- `base/shared/run-summary.ts`
- `base/shared/runner.ts`
- `base/shared/scope-suffix.ts`
- `base/shared/skill-form.ts`
- `base/shared/skills.ts`
- `base/shared/step.ts`
- `base/shared/stub-gh.ts`
- `base/shared/trust-shadow.ts`
- `base/shared/trust.ts`
- `base/shared/usage-limit.ts`
- `base/shared/workflow-rules.ts`
- `base/shared/workflows.ts`
- `base/skills/review-change/SKILL.md`
- `base/skills/review-change/references/door.md`
- `base/skills/review-change/references/findings.md`
- `base/skills/review-change/references/smells.md`
- `base/skills/review-change/references/spec.md`
- `base/skills/review-change/references/standards.md`
- `base/skills/ts-async-and-errors/SKILL.md`
- `base/skills/ts-async-and-errors/references/rules.md`
- `base/skills/ts-best-practices/SKILL.md`
- `base/skills/ts-best-practices/references/NOTICE.md`
- `base/skills/ts-best-practices/references/check_pack.py`
- `base/skills/ts-best-practices/references/ledger.md`
- `base/skills/ts-best-practices/references/precedence.md`
- `base/skills/ts-functions-and-flow/SKILL.md`
- `base/skills/ts-functions-and-flow/references/rules.md`
- `base/skills/ts-modules-and-structure/SKILL.md`
- `base/skills/ts-modules-and-structure/references/rules.md`
- `base/skills/ts-project-setup/SKILL.md`
- `base/skills/ts-project-setup/references/rules.md`
- `base/skills/ts-readability/SKILL.md`
- `base/skills/ts-readability/references/rules.md`
- `base/skills/ts-review/SKILL.md`
- `base/skills/ts-review/references/review-template.md`
- `base/skills/ts-type-design/SKILL.md`
- `base/skills/ts-type-design/references/rules.md`
- `base/skills/ts-web-delivery/SKILL.md`
- `base/skills/ts-web-delivery/references/rules.md`
- `base/skills/write-spec/SKILL.md`
- `base/skills/write-spec/references/research.md`
- `base/skills/write-spec/references/scope.md`
- `base/skills/write-spec/references/seams.md`
- `base/skills/write-spec/references/state-changing.md`
- `base/skills/write-spec/references/writing.md`
- `base/skills/writing-standard/SKILL.md`
- `base/skills/writing-standard/references/forms.md`
- `base/skills/writing-standard/references/rules.md`
- `base/spec/apply-comment.ts`
- `base/spec/blocked-by.ts`
- `base/spec/jobs.ts`
- `base/spec/links.ts`
- `base/spec/markdown-code.ts`
- `base/spec/related-issues.ts`
- `base/spec/spec-output.ts`
- `base/spec/spec-template.ts`
- `base/spec/steps.ts`
- `base/spec/stories.ts`
- `base/testing.ts`
