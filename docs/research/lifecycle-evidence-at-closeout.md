# What evidence of an issue's lifecycle survives to closeout

Research for [#79](https://github.com/NerdIT-Tech/software-factory/issues/79). The question: when the factory's work on one issue ends, what evidence of that issue's lifecycle can a job still read, with which token, and for how long?

Checked on 2026-12-14 against the docs linked below, the repository at `origin/main` (`936194d`), `@ai-hero/sandcastle` 0.18.0 as installed, and live API calls against issue #40 and pull request #59 in this repository.

## Summary

- **Durable, cheap to read:** comments, review bodies, inline review comments, pull request commits, and the issue timeline. They have no documented expiry. A job reads all of them with the default `GITHUB_TOKEN` and `issues: read` plus `pull-requests: read`.
- **Readable for 90 days:** workflow run logs and artifacts. This repository is public, so 90 days is both the default and the maximum. A job needs `actions: read` to read them, which no factory job grants today.
- **Not readable by API:** job summaries. GitHub documents no endpoint that returns them.
- **Lost today:** the agent's transcript, token usage, and cost. The factory runs Claude Code through Sandcastle, which reads the stream but keeps only the final text. The transcript and Sandcastle's log stay on the runner and disappear with it. The Actions log shows two lines per agent run.
- **No reliable run-to-issue link for successful runs.** Failure comments carry a `Run:` link, but success comments and review bodies don't. A queue run started by `workflow_dispatch` has a display title that doesn't name the issue.

## Evidence by source

| Source | Read with | Required permission | Readable for |
| --- | --- | --- | --- |
| Issue and pull request comments | `GET /repos/{o}/{r}/issues/{n}/comments` | `issues: read` (or `pull-requests: read` for a pull request) | No documented limit |
| Review bodies | `GET /repos/{o}/{r}/pulls/{n}/reviews` | `pull-requests: read` | No documented limit |
| Inline review comments | `GET /repos/{o}/{r}/pulls/{n}/comments` | `pull-requests: read` | No documented limit |
| Pull request commits, including `Address-Round` trailers | `GET /repos/{o}/{r}/pulls/{n}/commits` | `pull-requests: read` | No documented limit; at most 250 commits |
| Label history and other issue events | `GET /repos/{o}/{r}/issues/{n}/timeline` or `/events` | `issues: read` | No documented limit |
| Workflow run and job logs | `GET /repos/{o}/{r}/actions/jobs/{job_id}/logs` or `/actions/runs/{run_id}/logs` | `actions: read` | Repository retention: 90 days |
| Workflow artifacts | `GET /repos/{o}/{r}/actions/runs/{run_id}/artifacts`, then download | `actions: read` | `retention-days`, or repository retention: 90 days |
| Job summaries | None | Not applicable | Shown in the UI with the run; no API |
| Claude Code transcript | `~/.claude/projects/<project>/<session-id>.jsonl` on the runner | Not applicable | Until the runner ends, unless a step uploads it |
| Claude Code usage and cost | The `result` message of `--output-format json` or `stream-json` | Not applicable | Until the process ends, unless a step saves it |

The `GITHUB_TOKEN` is itself a GitHub App installation access token for the GitHub Actions app, so both tokens read the same endpoints. The difference is which permissions each token carries: a workflow grants `GITHUB_TOKEN` permissions per job, and the factory App grants what its installation and `create-github-app-token` call request. ([GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token), [Permissions required for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps))

## Comments, reviews, and commits

The factory writes most of its own evidence here, so this is the richest durable source.

- The factory posts issue comments for each stage change that needs a reason, such as "The specifier failed, so the factory retries once" and "The implementer didn't start". Failure comments end with `Run: <url>` (`implement/jobs.ts`, `address-review/jobs.ts`, `spec/jobs.ts`). Success comments, such as "The specifier wrote a spec into this issue", carry no run link.
- The reviewer posts each review as a pull request review whose body starts with `<!-- factory-review -->` and states the door. Pull request #59 has eight such reviews. A review object also carries `commit_id`, which ties each round to a head commit.
- The addresser ends each round's last commit message with an `Address-Round: N` trailer (`address-review/rounds.ts`). `GET /pulls/{n}/commits` returns those commits after the branch is deleted, but it lists at most 250 commits. ([Pull requests](https://docs.github.com/en/rest/pulls/pulls))
- Every factory comment and review is authored by `github-actions[bot]`. Any other workflow that uses `GITHUB_TOKEN` posts under the same login, so a Retrospective that filters by author also needs a marker, such as the `<!-- factory-review -->` comment.

The REST pages for these endpoints state no retention limit. The content lasts as long as the issue or pull request, unless someone edits or deletes it.

## Label history

The issue timeline records every label change with the actor and time. For issue #40 it shows this sequence:

```text
labeled    18:49:45  michaeldcanady       agent: spec
labeled    18:52:52  github-actions[bot]  agent: recovered
labeled    18:55:22  github-actions[bot]  agent: candidate
unlabeled  18:55:22  github-actions[bot]  agent: spec
unlabeled  18:55:22  github-actions[bot]  agent: recovered
unlabeled  22:48:49  michaeldcanady       agent: candidate
labeled    22:48:49  michaeldcanady       agent: implement
unlabeled  22:49:26  github-actions[bot]  agent: implement
labeled    22:49:26  github-actions[bot]  agent: in progress
unlabeled  22:51:51  github-actions[bot]  agent: in progress
labeled    22:51:51  github-actions[bot]  agent: pr open
closed     00:32:56  michaeldcanady
unlabeled  00:33:16  github-actions[bot]  agent: pr open
```

This is enough to reconstruct stages, retries (`agent: recovered`), and who moved each label. Some details matter for a reader:

- The timeline endpoint (`/issues/{n}/timeline`) returns `labeled`, `unlabeled`, `commented`, `cross-referenced`, `closed`, and issue type and relationship events, paged at most 100 at a time. The issue events endpoint (`/issues/{n}/events`) returns label events but not comments or cross-references. ([Timeline events](https://docs.github.com/en/rest/issues/timeline), [Issue event types](https://docs.github.com/en/rest/using-the-rest-api/issue-event-types))
- A `labeled` event carries `actor`, `created_at`, and `label.name`. It doesn't say which workflow run made the change.
- Address rounds don't show as labels. They show as review events and `Address-Round` trailers on the pull request.
- Neither issue endpoint documents a time limit. The 30-day, 300-event limit applies to the separate repository activity events API (`/repos/{o}/{r}/events`), not to these endpoints. ([Activity events](https://docs.github.com/en/rest/activity/events))

## Workflow run logs

- **Retention.** Logs and artifacts are kept for 90 days by default. A public repository can set 1 to 90 days, and a private one 1 to 400 days. A change applies only to new runs. ([Managing GitHub Actions settings for a repository](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository))
- **Access.** The job and run log endpoints return a redirect to a download URL that expires after 1 minute. A GitHub App token needs the Actions repository permission (read). ([Workflow jobs](https://docs.github.com/en/rest/actions/workflow-jobs), [Permissions required for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps)) For `GITHUB_TOKEN`, that is `actions: read` in the job's `permissions` block. When a workflow sets any permission, every unset permission is `none`, and every factory workflow starts from `permissions: {}`. ([Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax))
- **Content.** The agent's step logs almost nothing. The "Run the implementer" step of run `49174766841` (issue #40) logged two lines in about 100 seconds:

  ```text
  [implement-40] Started on branch agent/issue-40
    tail -f .sandcastle/logs/agent-issue-40-implement-40.log
  ```

  Sandcastle writes the agent's text and tool calls to `.sandcastle/logs/<branch>-<name>.log` in the checkout by default, not to stdout (`resolveRunLogging` and `FileDisplay` in Sandcastle's `dist/index.js`). No workflow uploads that file, so it ends with the runner. The logs of the other jobs (gate, claim, publish, closeout) show the factory's deterministic steps and are useful for timing.
- **Job and step timing.** `GET /actions/runs/{run_id}/jobs` returns each job's and step's `status`, `conclusion`, `started_at`, and `completed_at` for as long as the run exists. This gives agent wall-clock time per run without parsing logs.

## Workflow artifacts

- **Retention.** `actions/upload-artifact` keeps an artifact for the repository's retention, 90 days by default, unless the step sets `retention-days` (1 to 90). No factory workflow sets `retention-days`. The two artifacts of run `49174766841` expire on 2027-03-13, 90 days after the run. ([upload-artifact](https://github.com/actions/upload-artifact#retention-period))
- **Access.** Listing and downloading need the Actions permission (read), and the download redirect expires after 1 minute. ([Artifacts](https://docs.github.com/en/rest/actions/artifacts)) `actions/download-artifact` reads only the current run's artifacts unless you pass `github-token` and `run-id`; the token needs `actions: read`. ([download-artifact](https://github.com/actions/download-artifact#download-artifacts-from-other-workflow-runs-or-repositories))
- **Content today.** The factory uploads only what its next job needs:

  | Workflow | Artifact | Files |
  | --- | --- | --- |
  | `factory-spec` | `spec-issue`, `spec-result` | `issue.json`, `result.json` |
  | `factory-implement` | `implement-issue`, `implement-result` | `issue.json`, `result.json`, `notes.md`, `branch.bundle` |
  | `factory-pr-review` | `review-input`, `review-result` | `pr.json`, `diff.patch`, `review.json` |
  | `factory-address-review` | `address-input`, `address-result` | `address.json`, `address-result.json`, `address.bundle` |

  The implementer's `result.json` holds `commits` and `stdout`, where `stdout` is the agent's final text, capped at the last 20,000 characters (`MAX_STDOUT` in `implement/jobs.ts`). For issue #40 it held 1,645 characters. None of these artifacts holds the transcript, usage, or cost.
- `shared/workflow-rules.ts` checks that every uploaded file is one that a factory job declares. Uploading a transcript or usage file means declaring it in the job manifest.

## Job summaries

A step appends Markdown to `$GITHUB_STEP_SUMMARY`. Each step's summary is limited to 1 MiB, a job shows at most 20 step summaries, and the run summary page shows them. Deleting the run deletes them. The docs describe no API that reads a summary back, and the workflow jobs API returns only each step's status, conclusion, name, number, and times. ([Workflow commands](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands), [Workflow jobs](https://docs.github.com/en/rest/actions/workflow-jobs)) A job summary is for people, so a Retrospective can't use one as input. The factory writes none today.

## Claude Code transcript, usage, and cost

### What Claude Code emits

- With `--output-format json`, Claude Code prints one result object. With `stream-json`, the last `result` message carries the same fields. The fields include `subtype` (`success`, `error_max_turns`, `error_during_execution`, `error_max_budget_usd`, or `error_max_structured_output_retries`), `is_error`, `num_turns`, `duration_ms`, `duration_api_ms`, `total_cost_usd`, `usage`, per-model `modelUsage`, `permission_denials`, `session_id`, `stop_reason`, `terminal_reason`, and, on errors, `errors`. ([Agent SDK TypeScript reference, `SDKResultMessage`](https://code.claude.com/docs/en/agent-sdk/typescript#sdkresultmessage), [Run Claude Code programmatically](https://code.claude.com/docs/en/headless))
- `total_cost_usd` and `costUSD` are client-side estimates from a bundled price table, not billing data. ([Cost tracking](https://code.claude.com/docs/en/agent-sdk/cost-tracking)) The factory authenticates with `CLAUDE_CODE_OAUTH_TOKEN`, a subscription token, so the figure measures notional API spend, not money the factory pays. Token counts and turns are the reliable measures.
- Claude Code writes the transcript as JSONL to `~/.claude/projects/<project>/<session-id>.jsonl`, keeps it for 30 days by default (`cleanupPeriodDays`), and skips it with `--no-session-persistence`. The entry format is internal and changes between versions. ([Manage sessions](https://code.claude.com/docs/en/sessions#where-transcripts-are-stored)) On a GitHub-hosted runner, the 30 days don't matter: the file ends with the runner.

### What the factory keeps

The factory doesn't use `anthropics/claude-code-action`. It runs the CLI through Sandcastle (`shared/real-host.ts`), which builds this command:

```text
claude --print --verbose --permission-mode … --output-format stream-json --model … --effort … --max-turns … --max-budget-usd …
```

Sandcastle parses the stream line by line (`parseStreamJsonLine` in its `dist/chunk-JD3BLYJH.js`). It keeps assistant text, tool calls, the `result` text, and the `session_id`. It ignores the `result` message's `total_cost_usd`, `usage`, `num_turns`, `subtype`, and `permission_denials`. Sandcastle's `run()` result exposes `iterations[].sessionId`, `sessionFilePath`, and `usage`, a token count that it reads from the session file. It exposes no cost.

`shared/real-host.ts` keeps less again: `runForCommits` returns `commits` and `stdout`; `runForText` and `runForObject` return the parsed output. It drops the session ID, the session file path, and the usage. So, today, a Retrospective can't learn an agent run's tokens, turns, cost, stop reason, or tool calls from any source.

### What it would take to keep them

These are options for the map, not decisions:

- Read `iterations` from Sandcastle's `run()` result and write `sessionId` and `usage` into the job's result file.
- Upload the session JSONL (`sessionFilePath`) or the Sandcastle log as an artifact, with `retention-days` set on purpose. The transcript can hold secrets that a tool printed, and the repository is public, so anyone can download its artifacts.
- Capture the `result` message for its cost, turns, and `subtype`. This needs a Sandcastle `onAgentStreamEvent` handler or `verbose` raw-line logging (`buildAgentStreamHandler`), because Sandcastle's parser drops those fields.
- For comparison, `anthropics/claude-code-action` exposes an `execution_file` output (a path to the run's JSON output) and a `session_id` output, and writes a report to the step summary only when `display_report` is `true`. ([action.yml](https://github.com/anthropics/claude-code-action/blob/main/action.yml))

## Linking runs to an issue

A Retrospective has to find the runs that worked on its issue before it can read their logs or artifacts. The sources for that link are weak today:

- Failure and retry comments carry `Run: <url>`. Success comments and review bodies don't.
- A run that the `issues` event triggers has the issue title as its `display_title`. A run that `implement:next` dispatches with `workflow_dispatch` doesn't, and its claim job picks whichever issue heads the queue.
- Each `*-issue` or `*-input` artifact names the issue or pull request number inside its JSON, so a reader can download every recent run's input artifact and match. That costs one download per run.

## Timing for a Retrospective

- A Retrospective that runs from `factory-closeout` reads everything durable with the permissions that the closeout job already has (`issues: write`, `pull-requests: read`). It also needs `actions: read` to read logs and artifacts.
- Logs and artifacts from the issue's first runs are readable for 90 days after each run, so they survive closeout unless the issue's lifecycle runs longer than that.
- Events that `GITHUB_TOKEN` causes don't start new workflow runs, apart from `workflow_dispatch` and `repository_dispatch`. The factory moves labels with `GITHUB_TOKEN`, so its `agent: blocked` label can't trigger an `issues: labeled` workflow. A Retrospective at the Blocked stage must run in the job that blocks the issue, or that job must dispatch it. ([GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token))
