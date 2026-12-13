# GitHub's native relationship APIs and events

Research for the issue relationship model (ticket #46, map #45). Researched on 2026-12-13.

## Question

What do GitHub's native blocked-by links (issue dependencies) and parent/sub-issue links offer an automation that runs in GitHub Actions? For each link type, this note covers:

- The REST and GraphQL endpoints that read and write the link.
- Whether the endpoints take the issue number or the database ID.
- Whether the default workflow `GITHUB_TOKEN` can read and write the link.
- The limits.
- How a closed-as-not-planned issue appears.
- Which events fire when a link changes or a linked issue closes.

## Answer in brief

- **Reading and writing.** Both link types have full REST and GraphQL support. The path always names the issue by **number**. The *other* issue in a REST body or path is its **database `id`**, not its number. GraphQL uses node IDs for both issues.
- **`GITHUB_TOKEN`.** The `GITHUB_TOKEN` is a GitHub App installation access token. All of these endpoints accept installation access tokens. Reads need `issues: read`. Writes need `issues: write`, which also allows reads. The token is limited to the workflow's own repository.
- **Limits.** You can link up to 50 issues for each dependency type. A parent can have up to 100 sub-issues, nested up to eight levels deep. Each issue has at most one parent. A sub-issue must have the same owner as its parent.
- **Not planned.** No GitHub source says how a blocker closed as not planned is treated. The data model suggests that any closed blocker, whatever the reason, stops counting as an open blocker. The link stays in place, and the blocker shows `state: closed` and `state_reason: not_planned`. This note could not confirm that behavior live.
- **Events.** Webhooks have dedicated `issue_dependencies` and `sub_issues` events. **GitHub Actions can't trigger on either event.** The `issues` trigger has no activity type for link changes. When a blocker or sub-issue closes, the only Actions event is `issues: closed` for the closed issue itself. The linked issue gets no event. Also, an event caused by the `GITHUB_TOKEN` doesn't start a new workflow run.

## Blocked-by links (issue dependencies)

Issue dependencies became generally available on 2025-08-21 ([changelog][cl-deps]). They are available on GitHub Free, Pro, Team, and Enterprise Cloud.

### REST endpoints

From [REST API endpoints for issue dependencies][rest-deps]:

| Operation | Method and path | The other issue |
|---|---|---|
| List the issues that block this issue | `GET /repos/{owner}/{repo}/issues/{issue_number}/dependencies/blocked_by` | Not applicable |
| List the issues that this issue blocks | `GET /repos/{owner}/{repo}/issues/{issue_number}/dependencies/blocking` | Not applicable |
| Add a blocker | `POST /repos/{owner}/{repo}/issues/{issue_number}/dependencies/blocked_by` | Body `issue_id` (integer): "The id of the issue that blocks the current issue" |
| Remove a blocker | `DELETE /repos/{owner}/{repo}/issues/{issue_number}/dependencies/blocked_by/{issue_id}` | Path `issue_id`: "The id of the blocking issue to remove as a dependency" |

- `issue_number` is "The number that identifies the issue." `issue_id` is the issue's database `id`. In this repository, issue #46 has `id` `6986889109`. The number `46` is not a valid `issue_id`.
- REST has no "add blocking" endpoint. To say that A blocks B, add A as a blocker of B.
- The list endpoints are paginated: `per_page` defaults to 30, with a maximum of 100.
- Add returns `201`, `301`, `403`, `404`, `410`, or `422` ("Validation failed, or the endpoint has been spammed."). Remove returns `200`, `301`, `400`, `401`, `403`, `404`, or `410`.
- Add and remove can hit secondary rate limits if you call them "too quickly."

Every REST Issue object carries a dependency summary. A live read in this repository returned this for issue #47:

```json
"issue_dependencies_summary": {"blocked_by": 1, "blocking": 5, "total_blocked_by": 1, "total_blocking": 5}
```

### GraphQL

Confirmed by schema introspection of the live API:

- Mutations: `addBlockedBy(input: {issueId, blockingIssueId})` and `removeBlockedBy(input: {issueId, blockingIssueId})`. Both IDs are node IDs, for example `I_kwDOWJQEhs8AAAABoHN3lQ`.
- `Issue` fields:
  - `blockedBy` and `blocking`: each is an `IssueConnection`.
  - `issueDependenciesSummary`: has `blockedBy` ("Count of issues this issue is blocked by"), `blocking`, `totalBlockedBy` ("Total count of issues this issue is blocked by (open and closed)"), and `totalBlocking`.
- Timeline item types: `BLOCKED_BY_ADDED_EVENT`, `BLOCKED_BY_REMOVED_EVENT`, `BLOCKING_ADDED_EVENT`, and `BLOCKING_REMOVED_EVENT`.

### Other access paths

- GitHub CLI ([Creating issue dependencies][docs-deps]):
  - `gh issue create --blocked-by N --blocking N`
  - `gh issue edit N --add-blocked-by/--remove-blocked-by/--add-blocking/--remove-blocking`
  - `gh issue view N --json blockedBy,blocking`

  These commands take issue numbers or URLs.
- Search qualifiers: `is:blocked`, `is:blocking`, `blocked-by:<n>`, and `blocking:<n>` ([changelog][cl-deps]).

### Limits

- **Count.** "You can link up to 50 issues for each relationship type" ([changelog][cl-deps]).
- **Cross-repository.** No source states this rule outright. The evidence suggests that cross-repository links work:
  - The REST body takes a global database `id`, not a number within a repository.
  - The webhook payload has a separate `blocking_issue_repo` field.
  - The CLI docs show blockers as `octo-org/octo-repo#200`.

  Any cross-repository write from Actions is still limited by the `GITHUB_TOKEN` scope. For details, see the token section of this note.
- **Who can write.** The changelog says that people with at least triage permission can create dependencies.

## Parent and sub-issue links

### REST endpoints

From [REST API endpoints for sub-issues][rest-sub]:

| Operation | Method and path | The other issue |
|---|---|---|
| Get the parent | `GET /repos/{owner}/{repo}/issues/{issue_number}/parent` | Not applicable |
| List sub-issues | `GET /repos/{owner}/{repo}/issues/{issue_number}/sub_issues` | Not applicable |
| Add a sub-issue | `POST /repos/{owner}/{repo}/issues/{issue_number}/sub_issues` | Body `sub_issue_id` (database `id`). Optional `replace_parent` (boolean). |
| Remove a sub-issue | `DELETE /repos/{owner}/{repo}/issues/{issue_number}/sub_issue` (singular) | Body `sub_issue_id` (database `id`) |
| Reorder a sub-issue | `PATCH /repos/{owner}/{repo}/issues/{issue_number}/sub_issues/priority` | Body `sub_issue_id`, plus `after_id` or `before_id` |

- In each write, `issue_number` is the **parent's** number.
- The `sub_issue_id` "must belong to the same repository owner as the parent issue."
- Add returns `422` for validation failures. Add and remove can hit secondary rate limits.
- Every REST Issue object carries `parent_issue_url` and `sub_issues_summary`. A live read returned this for issue #45:

  ```json
  "sub_issues_summary": {"completed": 0, "percent_completed": 0, "total": 7}
  ```

### GraphQL

Confirmed by introspection:

- Mutations:
  - `addSubIssue(input: {issueId, subIssueId | subIssueUrl, replaceParent})`: accepts the sub-issue's node ID or its URL.
  - `removeSubIssue(input: {issueId, subIssueId})`
  - `reprioritizeSubIssue(input: {issueId, subIssueId, afterId | beforeId})`
- `Issue` fields: `parent`, `subIssues` (an `IssueConnection`), and `subIssuesSummary {total, completed, percentCompleted}`.
- Timeline item types: `SUB_ISSUE_ADDED_EVENT`, `SUB_ISSUE_REMOVED_EVENT`, `PARENT_ISSUE_ADDED_EVENT`, and `PARENT_ISSUE_REMOVED_EVENT`.

### Other access paths

GitHub CLI ([Adding sub-issues][docs-sub]):

- `gh issue create --parent N`
- `gh issue edit PARENT --add-sub-issue N` or `--remove-sub-issue N`
- `gh issue edit SUB --remove-parent`

### Limits

- "You can add up to 100 sub-issues per parent issue and create up to eight levels of nested sub-issues" ([Adding sub-issues][docs-sub]).
- **One parent.** Adding a sub-issue that already has a parent needs `replace_parent: true` (REST) or `replaceParent` (GraphQL).
- **Cross-repository.** Allowed within one owner. The web UI lets you "add issues from other repositories" ([Adding sub-issues][docs-sub]). The REST API requires the same repository owner ([REST sub-issues][rest-sub]).

## The `GITHUB_TOKEN`

- "The `GITHUB_TOKEN` secret is a GitHub App installation access token. … The token's permissions are limited to the repository that contains your workflow" ([GITHUB_TOKEN][gh-token]).
- [Permissions required for GitHub Apps][perm-apps] lists every endpoint in this note under **Repository permissions for "Issues"**. Each one accepts tokens of type `UAT, IAT`, which includes installation access tokens:
  - **Read** access: `GET` `blocked_by`, `blocking`, `parent`, and `sub_issues`.
  - **Write** access: `POST` and `DELETE` `blocked_by`; `POST` `sub_issues`; `DELETE` `sub_issue`; `PATCH` `sub_issues/priority`.

  No other permission is needed.
- The workflow `permissions` key `issues` maps to that GitHub App permission ([Workflow syntax][wf-syntax]). So `issues: read` is enough to read links, and `issues: write` can both read and write them.
- **Inference: cross-repository writes.** Because the token is limited to one repository, a write that touches an issue in another repository probably fails with the `GITHUB_TOKEN`. That would need a GitHub App or a personal access token instead. This note didn't test it.

## How a blocker closed as not planned appears

No GitHub doc or changelog says how a not-planned blocker is treated. The data model points to this behavior:

- Closing an issue doesn't remove its links. The list endpoints still return the closed blocker or sub-issue. Its `state` is `closed`, and its `state_reason` is `not_planned`. The GraphQL `stateReason` enum has `COMPLETED`, `NOT_PLANNED`, `DUPLICATE`, and `REOPENED`.
- `issueDependenciesSummary` has `blockedBy` as well as `totalBlockedBy` ("open and closed"). This means `blockedBy` counts only **open** blockers. The schema has no field that separates closures by reason. So a blocker closed as not planned probably stops counting as blocking, just like a completed blocker. An automation that wants "not planned means still blocked" must list the blockers and check `state_reason` itself.
- For sub-issues, `subIssuesSummary.completed` is "Count of completed sub-issues." No source says whether a not-planned sub-issue counts as completed.

None of these points was confirmed live. This repository has no closed issue that holds a link, and this research changed nothing.

## Events

### Webhooks

From [Webhook events and payloads][webhooks]:

- **`issue_dependencies`**: actions `blocked_by_added`, `blocked_by_removed`, `blocking_added`, and `blocking_removed`. The payload has `blocked_issue_id`, `blocked_issue`, `blocking_issue_id`, `blocking_issue`, and, for `blocked_by_*`, `blocking_issue_repo`.
- **`sub_issues`**: actions `parent_issue_added`, `parent_issue_removed`, `sub_issue_added`, and `sub_issue_removed`. The payload has `parent_issue_id`, `parent_issue`, `parent_issue_repo` or `sub_issue_repo`, `sub_issue_id`, and `sub_issue`.
- Both events are available to repository, organization, and GitHub App webhooks. A GitHub App needs at least read access to Issues to subscribe.
- The `issues` event has no link actions. Its actions are `assigned`, `closed`, `deleted`, `demilestoned`, `edited`, `field_added`, `field_removed`, `labeled`, `locked`, `milestoned`, `opened`, `pinned`, `reopened`, `status_changed`, `transferred`, `typed`, `unassigned`, `unlabeled`, `unlocked`, and `unpinned`.

### GitHub Actions triggers

From [Events that trigger workflows][wf-events]:

- **Link added or removed.** No `issue_dependencies` or `sub_issues` workflow trigger exists, and the `issues` trigger has no link activity type. **A workflow can't react to a link change directly.** The options are:
  - A `schedule` sweep.
  - A webhook receiver (a GitHub App or an external service) that calls `repository_dispatch` or `workflow_dispatch`.
  - Checking the links when some other event fires, such as `issues: labeled`.
- **Blocker or sub-issue closes.** `issues: closed` fires for the closed issue. To find what it blocked, call `GET …/dependencies/blocking`. To find its parent, call `GET …/parent` or read `parent_issue_url`. No event fires on the blocked issue or the parent.
- **Workflow file location.** An `issues` trigger runs only from the workflow file on the default branch.
- **Changes made with the `GITHUB_TOKEN`.** "Events triggered by the `GITHUB_TOKEN` will not create a new workflow run." The exceptions are `workflow_dispatch`, `repository_dispatch`, and some `pull_request` types ([GITHUB_TOKEN][gh-token]). So a factory job that closes a blocker with the `GITHUB_TOKEN` doesn't start an `issues: closed` workflow. The job must handle the effects on linked issues in the same run.

## Facts confirmed live in this repository

All checks were read-only, run on 2026-12-13 with `gh api`:

- `GET …/issues/51/dependencies/blocked_by` returned issues #46 and #47.
  - Each one was a full Issue object with `id`, `node_id`, `number`, `state`, `state_reason`, `issue_dependencies_summary`, `sub_issues_summary`, and `parent_issue_url`.
  - Issue #46 has `id` `6986889109` and `node_id` `I_kwDOWJQEhs8AAAABoHN3lQ`.
- `GET …/issues/46/dependencies/blocking` returned `[47, 51]`.
- `GET …/issues/46/parent` returned issue #45 with `sub_issues_summary.total` of `7`.
- `GET …/issues/45/sub_issues` returned issues #46 to #52. Each one has `parent_issue_url` set to issue #45.
- `GET …/issues/51/timeline` has `parent_issue_added` (with a `parent_issue` object) and `blocked_by_added` (with a `blocked_by` object) entries.
- `gh issue view` prints `parent`, `sub-issues`, `blocked-by`, and `blocking` rows.
- GraphQL introspection confirmed the mutations, the input fields, the `Issue` fields, and the timeline item types listed in this note.

## Related endpoints found along the way

A third native link type, **relates to**, exists:

- REST: `GET` and `POST …/issues/{issue_number}/relates_to` and `DELETE …/relates_to/{issue_id}`.
- GraphQL: `addRelatesTo`, `removeRelatesTo`, and `Issue.relatesTo`.
- Webhooks: an `issue_relates_to` event.

These use the same Issues permission ([Permissions required for GitHub Apps][perm-apps]).

## Sources

- [REST API endpoints for issue dependencies][rest-deps]
- [REST API endpoints for sub-issues][rest-sub]
- [Permissions required for GitHub Apps][perm-apps]
- [Permissions required for fine-grained personal access tokens](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens)
- [GITHUB_TOKEN][gh-token]
- [Workflow syntax for GitHub Actions: permissions][wf-syntax]
- [Events that trigger workflows][wf-events]
- [Webhook events and payloads][webhooks]
- [Creating issue dependencies][docs-deps]
- [Adding sub-issues][docs-sub]
- [Changelog: Dependencies on issues (2025-08-21)][cl-deps]
- GraphQL schema introspection of `https://api.github.com/graphql`

[rest-deps]: https://docs.github.com/en/rest/issues/issue-dependencies
[rest-sub]: https://docs.github.com/en/rest/issues/sub-issues
[perm-apps]: https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-issues
[gh-token]: https://docs.github.com/en/actions/concepts/security/github_token
[wf-syntax]: https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions
[wf-events]: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#issues
[webhooks]: https://docs.github.com/en/webhooks/webhook-events-and-payloads
[docs-deps]: https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-issue-dependencies
[docs-sub]: https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/adding-sub-issues
[cl-deps]: https://github.blog/changelog/2025-08-21-dependencies-on-issues/
