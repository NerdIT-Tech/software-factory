# Which post-merge signals GitHub gives the factory

Research for issue #253, which belongs to #250. The question: which GitHub signals can a deterministic job read after a merge, and what does each one cost, last, and prove? This note builds on [What outcome evidence the factory can read today](https://github.com/NerdIT-Tech/software-factory/issues/171) and doesn't repeat it.

Repository facts come from read-only calls on 2026-12-24. This note reports facts and options. It makes no decision.

## Short answer

- A deterministic job can read all five signals with read permissions. None of them needs a model.
- Traceability differs more than access does. Cycle time belongs to exactly one pull request. A failing check, a deployment, and a release belong to a commit, and the commit maps to a pull request. A failure can still come from an earlier merge or from an outage.
- A revert has no event and no field that names the reverted pull request. A job must match text or compare diffs.
- Checks, workflow runs, and commit statuses now expire with the Actions retention setting: 90 days by default, and at most 90 days in a public repository. A deployment's status history also lasts 90 days.
- An event that `GITHUB_TOKEN` causes starts no workflow, apart from a few exceptions. The releases that release-please publishes here are such events. A merge that `GITHUB_TOKEN` makes would be one too, so it would start neither `ci` on `main` nor `factory-closeout`.
- `workflow_run` is the direct trigger for a failing workflow on `main`. `check_run` and `check_suite` don't work for checks that GitHub Actions creates. `schedule` can sweep every signal, but it can run late or be dropped.
- The open reads from #171 work: the factory's token already reads comments, reviews, and label events on merged pull requests. The `closeout` job then fails on a write, most likely because it lacks `pull-requests: write`.

## The signals compared

"Starts a workflow" means when `GITHUB_TOKEN` causes the event. The general rule and its exceptions are in [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token#when-github_token-triggers-workflow-runs).

| Signal | Event | Read | Permission | Lasts | Starts a workflow | Traces to one pull request |
| --- | --- | --- | --- | --- | --- | --- |
| Failing check on `main` | `workflow_run`, or `status` for commit statuses | `GET /actions/runs`, `GET /commits/{ref}/check-runs`, `GET /commits/{ref}/status` | `actions: read`, `checks: read`, `statuses: read` | 90 days by default | No, for a push by `GITHUB_TOKEN` | The commit does. The cause might not. |
| Revert | None of its own. `push`, or `pull_request` with `closed` | `GET /commits`, `GET /pulls/{number}` | `contents: read`, `pull-requests: read` | No expiry found | No | Only by text or by diff |
| Deployment | `deployment`, `deployment_status` | `GET /deployments`, `GET /deployments/{id}/statuses` | `deployments: read` | Status history 90 days. The current status stays. | No | The commit does. A deployment can carry many merges. |
| Release | `release` | `GET /releases`, `GET /compare/{basehead}` | `contents: read` | No expiry found | No | No. A release holds many pull requests. |
| Cycle time | `pull_request` with `closed` | `GET /pulls/{number}`, reviews, timeline | `pull-requests: read` | No expiry found | No | Yes, exactly |

Sources for the permission column: [Permissions required for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps). That page says that these permissions are required for private resources, and that some endpoints serve public resources without them. Declare them anyway, because an adopting repository can be private.

"No expiry found" means that the documentation pages read for this note state no limit. It isn't a documented guarantee.

## Map a commit to its pull request

Failing checks, deployments, and releases all give a commit SHA. One call turns it into a pull request.

- **Confirmed.** `GET /repos/{owner}/{repo}/commits/{commit_sha}/pulls` "lists the merged pull request that introduced the commit to the repository" ([source](https://docs.github.com/en/rest/commits/commits#list-pull-requests-associated-with-a-commit)). It needs `pull-requests: read`.
- **Confirmed here.** `main` has 77 commits. For 64 of them, the call returns exactly one pull request whose `merge_commit_sha` is that commit. The other 13 return none. They date from the extraction of this repository on 2026-12-06 or earlier.
- **Confirmed here.** This repository allows squash merges only, so one merge is one commit (`GET /repos/NerdIT-Tech/software-factory`). An adopting repository can allow other methods.
- **Confirmed here.** Don't use the `pull_requests` array on a workflow run. It was empty on each of the 100 latest push runs on `main`.
- **Not reliable.** A `(#103)` in a commit title can name a pull request in another repository. Commit `e91f5c6a` came from the source repository with such a number.

## Failing checks on the default branch

### What a job can read

- `GET /repos/{owner}/{repo}/actions/runs` filters by `branch`, `event`, `status`, `created`, and `head_sha`. A filtered search returns at most 1,000 results ([source](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-repository)).
- `GET /repos/{owner}/{repo}/commits/{ref}/check-runs` covers third-party apps too, but only checks, not commit statuses ([source](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference)). Commit statuses are a [separate resource](https://docs.github.com/en/rest/commits/statuses).

### Retention changed in October 2026

Since October 1, 2026, the Actions retention policy covers checks, workflow runs, and commit statuses, including those from third parties. Before that, GitHub kept them for more than 400 days. The default is 90 days. A public repository can set 1 to 90 days, and a private one 1 to 400 days ([source](https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization), [changelog](https://github.blog/changelog/2026-07-17-actions-retention-will-cover-checks-workflow-runs-and-statuses/)).

The 14-day post-merge window (`shared/trust.ts:45`) fits inside the default, but not inside a shorter setting that an adopting repository can choose.

### Triggers

- **Confirmed.** `check_run` and `check_suite` don't start a workflow when GitHub Actions created the check suite ([source](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#check_run)). They suit third-party checks only.
- **Confirmed.** `workflow_run` with `completed` fires whatever the conclusion, and the payload has `conclusion` ([source](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)).

### Limits on what a failure proves

- **Unrelated runs share the commit.** The latest `main` commit, `08390e2b`, carries `ci` and `release-please` push runs, and also 34 runs of `factory-implement` and `factory-spec` that issue events started. A job that reads every check on the commit would count those. Filter by `event=push` and by workflow.
- **Cancelled runs hide results.** `ci` cancels a run in progress when a newer push arrives (`.github/workflows/ci.yml:11-13`). Of the last 50 `ci` push runs on `main`, 5 were cancelled and none failed. The next completed run then covers more than one merge.
- **Outages look like failures.** The only failed push run in that sample is a `release-please` run on the merge of #104. Its [log](https://github.com/NerdIT-Tech/software-factory/actions/runs/49319521870) says that no GitHub server was available. The pull request didn't cause it.

**Inference.** A failure traces to one pull request only when the previous push run of the same workflow completed successfully on the parent commit, and a rerun fails again. Otherwise, the honest answer is the range of merges since the last success.

## Reverts

### What GitHub records

- **Confirmed.** Reverting on GitHub creates a new pull request ([source](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/reverting-a-pull-request)). That page doesn't document the new pull request's title or body.
- **Confirmed.** No stored link exists in GraphQL. `PullRequest` has `revertUrl`, which is the address of the revert action. Only the reply to the `revertPullRequest` mutation pairs the two pull requests, and `PullRequestTimelineItemsItemType` has no revert event ([public schema](https://docs.github.com/public/fpt/schema.docs.graphql)).
- **Confirmed.** `git revert` starts the message body with "This reverts", followed by the full commit name. The `--reference` option or the `revert.reference` setting changes that format ([source](https://git-scm.com/docs/git-revert)). A person can also edit the message.
- **Confirmed.** When one pull request mentions another, the mentioned one gets a `cross-referenced` timeline event ([source](https://docs.github.com/en/rest/using-the-rest-api/issue-event-types#cross-referenced)). The event says that a mention happened, not that it was a revert.

### What this repository shows

There is no revert here to test against. No commit on `main` and no pull request is one. A loose search for the word finds only false matches: one commit (`f4910af4`) and pull requests #104, #186, and #241.

### Ways to detect one

| Way | Finds | Misses or gets wrong |
| --- | --- | --- |
| Match `Reverts <repo>#N` in a merged pull request's body | A revert made with the GitHub button, if nobody edits the body | A manual revert. The format isn't documented on the page above. |
| Match `This reverts commit <sha>` in a commit on `main`, then map the SHA | A `git revert`, if the merge keeps the message | A `--reference` revert, an edited message, or a SHA from a branch that was squashed |
| Compare diffs for an exact inverse | A clean revert, whatever the text says | A partial revert, or one with extra changes. Costs a diff for each candidate. |

This repository's squash setting is `COMMIT_MESSAGES`, so commit messages survive in the squash body. Another repository's setting can drop them.

Issue #185 already specifies the first way and a clean-revert check, and #236 specifies the job that uses them. Both are open. **Inference:** text matching alone gives few false positives when it's strict, and an unknown number of misses.

## Deployments and deployment statuses

- **Confirmed.** A workflow job that names an environment creates a deployment, and its statuses follow the job's status. Setting `deployment: false` turns that off ([source](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments)).
- **Confirmed.** GitHub deletes earlier deployment statuses after 90 days. The current status stays on the deployment ([source](https://docs.github.com/en/rest/deployments/statuses#data-retention)).
- **Confirmed.** `deployment_status` doesn't start a workflow when the state is `inactive`. The ref is empty when the deployment was created from a SHA ([source](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#deployment_status)).
- **Confirmed here.** In this repository, a deployment doesn't mean that anything shipped. The only environments are `factory-agent` and `factory-publish`, which hold credentials for factory jobs (for example, `.github/workflows/factory-implement.yml:113` and `:201`). The latest 30 deployments include several on unmerged branches, such as `agent/issue-209`.

A detector therefore needs the names of the environments that count, and a filter on commits that are on `main`. Only the adopting repository knows those names.

**Inference.** A failed deployment traces to one pull request only when each merge deploys by itself. When a deployment carries several merges, the candidates are the commits between the last successful deployment's SHA and this one.

**Unconfirmed.** Whether a deployment that an Actions job creates through `environment:` starts a `deployment_status` workflow. The general `GITHUB_TOKEN` rule suggests that it doesn't, and the event's description speaks of a status from a third party. No workflow here listens, so there is nothing to observe. `workflow_run` on the deploying workflow avoids the question.

## Releases

- **Confirmed.** `release` has the activity types `published`, `unpublished`, `created`, `edited`, `deleted`, `prereleased`, and `released` ([source](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#release)).
- **Confirmed here.** `github-actions[bot]` published v0.2.0 and v0.3.0, because release-please runs with the default token (`.github/workflows/release-please.yml`). By the token rule, those releases start no `release` workflow. A detector can use `workflow_run` on `release-please` or a schedule instead.
- **Confirmed here.** The release notes aren't a full list of merges. `v0.2.0...v0.3.0` holds 24 commits, and the v0.3.0 notes link 15 pull requests. Use the compare endpoint, then map each commit.

A release says that a change shipped, not whether it worked. **Inference:** its value is as a boundary, such as "was this change released before its revert?" A patch release soon after another is a weak hint of a defect that names no pull request.

## Pull request cycle time

- **Confirmed.** `GET /repos/{owner}/{repo}/pulls/{pull_number}` returns `created_at`, `merged_at`, `closed_at`, and `merge_commit_sha` ([source](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request)). For #244, that gives 18 minutes and 40 seconds from open to merge.
- **Confirmed.** Finer phases are available: review times from the reviews, and `ready_for_review` and label events from the timeline ([source](https://docs.github.com/en/rest/issues/timeline)).
- **Confirmed.** The host already reads the review, close, and merge times through `prs.times` (`shared/real-host.ts:607`). Neither `PrTimes` nor `PrView` in `shared/host.ts` holds the creation time, so open-to-merge needs one more field.

Cycle time is exact and cheap, but it measures speed, not the outcome of a merge. It also includes the time that a person takes to respond.

## What the earlier findings left open

### Can the factory's token read a merged pull request?

Yes, for comments, reviews, and issue events. The evidence is the [closeout run for #244](https://github.com/NerdIT-Tech/software-factory/actions/runs/51498675862), whose token had only `contents: read`, `issues: write`, `pull-requests: read`, and `metadata: read`:

1. `compareShadow` makes every read before its first write (`closeout/compare.ts:157-166` and `:195`). The reads include comments, reviews, issue events, times, and required checks.
2. The run passed all of them and failed only at the first write, `POST /issues/244/comments`, with HTTP 403.

The timeline endpoint itself wasn't in that run. It also needs only `issues: read` or `pull-requests: read` ([source](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-issues)). An unauthenticated call for #244 returned HTTP 200, so on this public repository any caller can read it.

The timeline also keeps growing after a merge. Across the 30 most recently merged pull requests, it shows later `cross-referenced`, `commented`, and `labeled` events. The issue events endpoint doesn't return `cross-referenced`, so only the timeline shows a later mention.

This was a public repository. The same reads on a private one are documented but untested. In particular, `requiredChecks` might need `checks: read` and `statuses: read` there.

### Can a job tell who wrote a comment, and when?

Yes. The earlier note found bodies only, and that's still true of `Issue.comments`. The host has since gained `prs.comments`, which returns the author, the creation time, and whether anyone edited it (`shared/real-host.ts:601-606`).

### A defect found on the way

Each `closeout` run on a merged agent pull request since 2026-12-23 22:19 UTC has failed with that 403: seven in a row, for #228, #229, #233, #234, #235, #198, and #244. The labels moved first, so the issues closed out correctly, but no comparison record was written. The workflow grants `pull-requests: read` (`.github/workflows/factory-closeout.yml:29-32`), and `issues: write` wasn't enough to comment on a pull request. **Inference:** the job needs `pull-requests: write`, as the earlier note predicted. No run has tested that fix. R-FACTORY-008 relies on these records.

## Ways to start a detector

| Trigger | Good for | Limits |
| --- | --- | --- |
| `workflow_run` | A failed `ci`, deploy, or release workflow, right after it ends | See the following list |
| `schedule` | Every signal, and the end of a time window | See the following list |
| `push` to `main` | A revert commit, right after the merge | Runs before the checks finish. Doesn't run for a push by `GITHUB_TOKEN`. |
| `pull_request` with `closed` | A merged revert pull request, and cycle time | Doesn't run for a merge by `GITHUB_TOKEN`. |
| `pull_request` with `labeled` | A person's label after a merge | Doesn't run for a label that `GITHUB_TOKEN` adds. |
| `workflow_dispatch` | A rerun by hand, or a start from another job | Needs a caller. It's an exception to the token rule, and `host.dispatch` already uses it. |

Limits of `workflow_run` ([source](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)):

- The workflow file must be on the default branch, and the run uses the last commit there, not the commit that failed. Read the failing SHA from the payload.
- It chains at most three levels of workflows.
- It gets secrets and write tokens even if the first workflow had none, so it must not run code from the triggering run.
- It names the workflows to watch. An adopting repository's names differ.
- `ci` also runs on pull requests, so a detector must check that the triggering event was `push` and the branch was `main`.

Limits of `schedule` ([source](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)):

- The shortest interval is 5 minutes. Runs can be late at busy times, such as the start of an hour, and some can be dropped.
- It runs only on the default branch.
- In a public repository, GitHub turns it off after 60 days without repository activity.
- A sweep must fit the `GITHUB_TOKEN` limit of 1,000 requests per hour for each repository ([source](https://docs.github.com/en/actions/reference/limits)).

**Inference.** Because a scheduled run can be dropped, a sweep should look back over a window instead of "since the last run". R-FACTORY-003 already requires a second run to change nothing, which makes an overlapping window safe. It also requires each non-agent step to be a pinned action or a one-line call into tested TypeScript.

**Inference.** Today a person merges, so `push` and `closed` fire. If the factory later merges at Rung 3 with `GITHUB_TOKEN`, those events start nothing. The documentation names a GitHub App token as the way around that, and the factory already has one for pushes (`.github/workflows/factory-implement.yml:232-239`).

## Options for the decision

1. **Events only.** Use `workflow_run` for failures and `closed` for reverts. Fast and cheap, but a missed event is lost.
2. **Schedule only.** One daily sweep reads every signal. Simple and self-healing, but slow, and an idle public repository turns it off.
3. **Both.** Events for speed, and a sweep to catch misses. Two workflows to maintain, and each finding needs a stable key so that it's reported once.

The signals also differ in how much a job can claim. A strict revert match names one pull request. A failing check names a pull request or a range. Deployment signals need configuration from the adopting repository. Releases and cycle time give context, not a verdict.

## What stays unconfirmed

- The exact title and body of a revert pull request that GitHub creates. No revert exists here, and the documentation doesn't state the format.
- Whether an Actions-created deployment starts a `deployment_status` workflow.
- Whether `workflow_run` fires for a run that `GITHUB_TOKEN` started through `workflow_dispatch`. The documentation read for this note doesn't say.
- How long GitHub keeps pull requests, comments, timeline events, releases, and deployments. No limit was found.
- This repository's own retention setting. The endpoint returned HTTP 403 to the token used here.
- The same reads by `GITHUB_TOKEN` in a private repository.
