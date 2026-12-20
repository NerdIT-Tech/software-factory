# What outcome evidence the factory can read today

Research for issue #171, which belongs to #170. The question: what can the factory read about what happened after a merge, such as a revert, a defect traced to a merge, or a door raised after merge? What does the Run record hold? Can a verdict be stored durably and read back by a later job?

## Short answer

- The factory reads nothing about a pull request after it merges. The closeout job reads one fact, that the pull request merged, and then moves the issue's labels.
- The Run record describes one run's cost and behavior, not its outcome. It has no field that links a run to a pull request, a merge, or a later event.
- Durable storage exists in three forms: issue labels, issue and pull request comments, and files committed to a branch. The factory reads the first two back today. No job stores or reads a verdict.

## What the factory reads after a merge

### The closeout job

`closeout/jobs.ts` is the only code that runs after a pull request closes. It receives `prNumber`, `branch`, and a `merged` boolean. It then does three things:

1. Finds the issue from the branch name with `issueOfBranch` (`shared/branch.ts`).
2. Skips the work when another pull request is open for the same branch, or when the issue isn't at the `PrOpen` stage.
3. Reports the `pr-merged` or `pr-closed` event through `applyEvent` (`shared/issue.ts`), which edits labels. On a close without a merge, it also posts one comment.

The workflow `.github/workflows/factory-closeout.yml` triggers on the closing event only. Its permissions are `contents: read`, `issues: write`, and `pull-requests: read`. It never runs again for that pull request.

### What the host interface can read

`shared/host.ts` defines `FactoryHost`, the only way a job reads GitHub. Its read calls that touch merged work are:

| Call | Returns | Outcome use |
| --- | --- | --- |
| `prs.view(number)` | `PrView`: `state` (`OPEN`, `CLOSED`, `MERGED`), labels, `commits`, `files`, `headSha`, `baseRef` | The state shows the pull request merged. It has no merge time, merge commit SHA, or merger. |
| `prs.reviewBodies(number)` | Bodies of reviews posted | Review text only. |
| `prs.checks(number)` | `CheckResult` list | Checks at the head, not on the default branch after the merge. |
| `issues.view(number)` | `Issue`: labels, `issueType`, `createdAt`, `comments` | Comments are the only free-form store the host reads. |
| `issues.find`, `blockedBy`, `blocking`, `parent`, `subIssues` | `LinkedIssue` with `state` and `closeReason` | Shows whether a linked issue is open or closed. It doesn't show when it reopened. |
| `git.commitMessages(base, head)`, `git.changedPaths`, `git.mergeBase` | Commit messages and paths for a range | Could find a commit whose message says it reverts another, but no job asks. |

The host has no call that lists commits on the default branch after a merge, lists issues by creation date or label history, or reads timeline events. `issues.list(label)` returns open issues only, and `listRecentlyUpdated` returns open issues only.

### Each kind of evidence

| Evidence | Readable today? | Why |
| --- | --- | --- |
| A revert of a merged pull request | No | No host call reads the default branch's history after the merge, and no job searches for a revert pull request. |
| A defect traced to a merge | No | Nothing links a later issue to a merged pull request. The Bug Issue type exists (R-FACTORY-004, `docs/adrs/0004-issue-types.md`), but the factory never relates a bug to the change that caused it. |
| A door raised after merge | No | `pr-review/jobs.ts` sets a door only while the pull request is open. R-FACTORY-002 lets the reviewer raise a door, but the review job doesn't run on a merged pull request, and the current door isn't stored anywhere except the label. |
| That the pull request merged | Yes | The `merged` input of `closeout`, and `PrView.state`. |
| That a one-way door was labeled at merge time | Partly | The label stays on the merged pull request, so `PrView.labels` shows the door at the last edit. Without label history, the factory can't tell whether the door was raised late. |

### What the GitHub API offers that the factory doesn't use

These are the primary sources for what is possible. Each is a read the host would need to gain.

- A pull request resource carries `merged_at` and `merge_commit_sha`. Source: [REST API endpoints for pull requests](https://docs.github.com/en/rest/pulls/pulls). `PrView` (`shared/host.ts`) reads neither.
- The issue timeline lists events for an issue or pull request, including `labeled`, `reopened`, `closed`, and cross-references. Source: [REST API endpoints for timeline events](https://docs.github.com/en/rest/issues/timeline). This is the one source that shows a label added after merge and a later issue that mentions the pull request.
- Issue events list `labeled`, `closed`, `reopened`, and `merged` events for a repository. Source: [REST API endpoints for issue events](https://docs.github.com/en/rest/issues/events).
- A revert has no dedicated field in the REST resources above. A detector would have to match a revert pull request by title and body, or a commit by message. That is a convention that the reader would have to confirm against real data, not a documented API guarantee.

## What the Run record holds

### Two names for one thing

`GLOSSARY.md` defines **Run record** as "The numbers that one Agent step run leaves behind: what it used, against which limits, and why it stopped. It never holds what the agent read or wrote."

The code has no type called a Run record. The nearest is `RunSummary` in `shared/run-summary.ts`, which R-FACTORY-006 (`docs/adrs/0006-shared-pinned-skills.md`) requires each run to publish as `run/run-summary.json`.

### The fields of `RunSummary`

| Field | Holds |
| --- | --- |
| `role`, `name` | The Role and the run's name |
| `granted` | Skills that the Role contract granted |
| `invoked` | Skills that the agent invoked, in order of first use |
| `tools` | Call count per known built-in tool |
| `turns` | Number of model responses |
| `tokens` | `input`, `output`, `cacheRead`, `cacheCreation` |
| `signal` | The completion signal that ended the run, or `null` |
| `finished` | `false` when the runner stopped the run, such as on a timeout |
| `transcript` | `read` or `missing` |

### Gaps between the glossary and the code

- The glossary says the record holds "against which limits". `RunSummary` holds no limit, such as the spend limit or the idle timeout (`idleTimeoutSeconds` in `AgentRequest`).
- The glossary says "why it stopped". `RunSummary` gives `signal` and `finished`, which cover a completion signal and a runner stop but not a usage limit or an error.

### Outcome fields that are missing

`RunSummary` has no field for any of these:

- The pull request number, branch, or head SHA that the run produced.
- The issue number the run worked on.
- The Spec or Role contract version that the run used.
- The merge result, merge time, or merge commit SHA.
- A later revert, defect, or door change.
- A verdict, in any form.

The summary can't be joined to a pull request from its own content. A reader would join through the workflow run that uploaded it, and the run's own metadata.

### Where the record lives

- It is written by `writeRunSummary` in `shared/real-host.ts` into the run's workspace, and `shared/manifest.ts` lists it as an optional write of each agent job.
- `.github/workflows/factory-implement.yml` uploads it with `actions/upload-artifact` as `implement-run-summary`, under `if: always()`.
- R-FACTORY-006 forbids publishing a transcript or copying a tool's input or output into it. Any new field must keep to names and counts, or be a deliberate amendment to that rule.

## Can a verdict be stored and read back?

There are three durable places. The table says what each gives and what the factory does with it today.

| Place | Lifetime | Read back today? | Fit for a verdict |
| --- | --- | --- | --- |
| Workflow artifact | 90 days by default for checks, runs, artifacts, and logs. A public repository can set 1 to 90 days. Source: [Configuring the retention period for GitHub Actions artifacts and logs](https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization) | Yes, across runs. `address:prepare` in `shared/manifest.ts` downloads the review artifact from another run with `gh run download` (source `other-run`). | Poor for a verdict about a merge. A verdict can need to be read after the retention period, and a job needs the run ID to find it. |
| Label | Until someone removes it | Yes. Every job reads labels through `Issue.labels` and `PrView.labels`. | Fits a bounded, closed set of values only. All label names live in `shared/labels.ts`, and a test fails if another file spells one. A verdict with a reason doesn't fit. |
| Comment | Until someone deletes it | Yes, `Issue.comments` and `prs.reviewBodies`. The reviewer already marks its reviews with the hidden marker `REVIEW_MARKER` (`pr-review/render.ts`) and detects them on a follow-up (`pr-review/jobs.ts`). | Fits free text and a structured block. A person can edit or delete it, and only the host's token for that repository can post it. |
| File on a branch | As long as the branch exists | Not by the host. `git.commitFiles` writes files, but no call reads a file from another ref except `git.revision(ref)` (`RevisionReader`). | Fits history, but a write to the default branch needs a pull request, and a change under a human-review path is a one-way door (R-FACTORY-002). |

### What is established

- Comments with a hidden marker are a working pattern. `pr-review/render.ts` writes `<!-- factory-review -->`, and `pr-review/jobs.ts` sets `situation: "followup"` when a review body contains it. A verdict comment could use the same pattern, though no code does.
- Cross-run reads work only for artifacts, and only with a run ID.
- The `closeout` workflow has `issues: write` and can already post a comment, so a verdict comment on the issue needs no new permission. A write to a pull request needs `pull-requests: write`, which the workflow lacks.

### What is not established

- Whether the issue's comment list is the right home. The `Issue.comments` array holds bodies only, with no author or timestamp, so a reader can't tell a person's comment from the factory's, or which came last.
- Whether a merged pull request's timeline is readable by the factory's token. This research did not call the API.
- How to detect a revert reliably. Only the convention above is known.

## Gaps that a later issue would need to close

1. A way to read events after a merge: `merged_at` and `merge_commit_sha` on the pull request, and the timeline for labels and cross-references.
2. A trigger. Closeout is the only post-merge job and runs once at close. A later outcome needs a scheduled or event-driven job, and `docs/adrs/0003-workflow-straitjacket.md` governs any new workflow.
3. A link from a run to what it produced, in the run summary or beside it.
4. A place for a verdict that outlives artifact retention, and an author-and-time field on comments so a reader can trust it.
5. A decision on R-FACTORY-006's ban on copying content into the summary, if a verdict is to travel with it.

## Sources

In this repository:

- `GLOSSARY.md`, entries Run record, Door, Retrospective, Stage
- `docs/adrs/0002-door-rules.md` (R-FACTORY-002), `docs/adrs/0004-issue-types.md`, `docs/adrs/0006-shared-pinned-skills.md` (R-FACTORY-006)
- `shared/run-summary.ts`, `shared/real-host.ts`, `shared/host.ts`, `shared/issue.ts`, `shared/lifecycle.ts`, `shared/labels.ts`, `shared/manifest.ts`
- `closeout/jobs.ts`, `pr-review/render.ts`, `pr-review/jobs.ts`
- `.github/workflows/factory-closeout.yml`, `.github/workflows/factory-implement.yml`

GitHub documentation:

- [REST API endpoints for pull requests](https://docs.github.com/en/rest/pulls/pulls)
- [REST API endpoints for timeline events](https://docs.github.com/en/rest/issues/timeline)
- [REST API endpoints for issue events](https://docs.github.com/en/rest/issues/events)
- [Configuring the retention period for GitHub Actions artifacts and logs in your organization](https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization)
