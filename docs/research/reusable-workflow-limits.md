# What GitHub allows a reusable workflow to do

Research for [issue 407](https://github.com/NerdIT-Tech/software-factory/issues/407), which belongs to [the planning map](https://github.com/NerdIT-Tech/software-factory/issues/406). It covers GitHub.com on December 31, 2026. It reports facts and what they rule out, and it leaves the design decisions to other tickets.

A **caller** is the workflow in the Adopter that has the trigger events. A **called workflow** is the reusable workflow in the Factory base.

The claims come from GitHub's documentation, its changelog, and the source of official repositories. "Parser source" means the workflow parser in `actions/runner`. It shows GitHub's rules, but GitHub's servers apply them, so it isn't proof of what the servers run today. No test workflow ran for this research.

## Summary

- **Secrets:** The called job sets `environment:`, and the calling job can't. The caller must still pass each environment secret, either with `secrets: inherit` or by name. A name works even if the secret exists only in the environment. If the caller passes nothing, the secret is an empty string and the run shows no error. Variables need no passing.
- **Permissions:** The caller sets the maximum, and a called workflow can only lower it. If a called job asks for more, the call is invalid. The calling job must therefore grant the union of what every called job asks for.
- **Its own version:** `job.workflow_repository`, `job.workflow_ref`, and `job.workflow_sha` name the called workflow. `github.workflow_ref`, `github.workflow_sha`, `github.ref`, and `github.sha` all name the caller's side.
- **Location:** A reusable workflow must be directly in `.github/workflows/`. The whole `github` context comes from the caller, so `actions/checkout` checks out the Adopter by default.
- **Local actions:** `uses: $/path` runs an action from the called workflow's own repository at the same commit, with no checkout. `uses: ./path` reads the runner's workspace, which normally holds the Adopter.
- **Starting and queuing:** `gh workflow run <file>` can start a caller that declares `workflow_dispatch`, and `GITHUB_TOKEN` can do it with `actions: write`. It can't start a file that declares only `workflow_call`. Both files can set `concurrency`, but they must not use the same group with `cancel-in-progress: true`.
- **Pinning:** A tag can move, unless it belongs to an immutable release. A commit SHA can't. Dependabot updates reusable workflows pinned by tag or by SHA. It updates an npm git dependency pinned by version tag, and never one pinned by SHA.

## Secrets and variables

### Facts

- A job that calls a reusable workflow accepts only a short list of keywords. `environment`, `env`, `runs-on`, and `timeout-minutes` aren't on it. [Supported keywords](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#supported-keywords-for-jobs-that-call-a-reusable-workflow)
- To use an environment secret, the job in the called workflow sets `environment`. The docs then say: "The caller workflow must still pass the secret. Use `secrets: inherit` or pass the secret by name". They add: "You can pass a secret by name even if it only exists in the environment." [Using inputs and secrets](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#using-inputs-and-secrets-in-a-reusable-workflow)
- An environment secret takes precedence over a repository or organization secret with the same name, with both ways of passing. The job that sets `environment` receives the environment's value. [Same section](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#using-inputs-and-secrets-in-a-reusable-workflow)
- If the caller doesn't pass the secret, it "resolves to an empty string in the reusable workflow. The workflow run doesn't show an error." [Same section](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#using-inputs-and-secrets-in-a-reusable-workflow)
- `required: true` in `on.workflow_call.secrets` makes the run fail when the caller doesn't pass the secret. It doesn't check that the secret has a value. [Same section](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#using-inputs-and-secrets-in-a-reusable-workflow)
- With `secrets: inherit`, the parser source skips the `required` check at load time. [`ValidateWorkflowJobSecrets`](https://github.com/actions/runner/blob/55f52e57985ab40b2bce0e5747564787525abaae/src/Sdk/WorkflowParser/Conversion/WorkflowTemplateConverter.cs#L2181)
- A secret passed by name must be declared in the called workflow. An undeclared name is an error. A secret passed with `inherit` needs no declaration. [`on.workflow_call.secrets`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_callsecrets), [using inputs and secrets](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#using-inputs-and-secrets-in-a-reusable-workflow)
- `secrets: inherit` passes every organization, repository, and environment secret that the caller can access. It works across repositories in one organization. [`jobs.<job_id>.secrets.inherit`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idsecretsinherit)
- Only a job that references an environment gets that environment's secrets and variables. [Environment secrets](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#environment-secrets), [environment variables](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#environment-variables)
- The `vars` context in a called workflow holds the variables of the caller's repository, not those of the called workflow's repository. [Configuration variable precedence](https://docs.github.com/en/actions/reference/workflows-and-actions/variables#configuration-variable-precedence)
- The environment is the caller's. GitHub's sample OIDC token for a called job has the subject `repo:octo-org/octo-repo:environment:prod`, where `octo-org/octo-repo` is the caller. [OIDC with reusable workflows](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-with-reusable-workflows#how-the-token-works-with-reusable-workflows)
- Environments, their secrets, and deployment protection rules are available in public repositories on the free plan. In a private repository, environment secrets need a paid plan. [Environment secrets](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#environment-secrets)
- Workflow-level `env` values don't cross between the caller and the called workflow in either direction. [Limitations](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#limitations-of-reusable-workflows)

### What the facts rule out

- An Adopter can't rely on its environments alone. A caller with no `secrets:` key gives the Agent step an empty `CLAUDE_CODE_OAUTH_TOKEN`, and GitHub reports no error.
- `FACTORY_APP_SLUG` can't be only an environment variable with today's jobs. `factory-pr-review.yml` reads it in a job that sets no environment. `FACTORY_APP_ID` is read only in jobs that set `factory-publish`.
- Passing a secret doesn't widen who gets an environment-only secret, because only a job that sets the environment receives it. If the same name also exists at the repository or organization level, every job in the called workflow can read that value.

## Permissions

### Facts

- "The `GITHUB_TOKEN` permissions passed from the caller workflow can be only downgraded (not elevated) by the called workflow." [Supported keywords, note](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#supported-keywords-for-jobs-that-call-a-reusable-workflow)
- If the calling job sets no `permissions`, the called workflow gets the default permissions for `GITHUB_TOKEN`. [Same note](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#supported-keywords-for-jobs-that-call-a-reusable-workflow) Permissions set at the caller's workflow level apply to its jobs first. [How permissions are calculated](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#how-permissions-are-calculated-for-a-workflow-job)
- When a called job asks for more, the parser source records a validation error instead of lowering the request: "The nested job '…' is requesting '…', but is only allowed '…'." [`PermissionsHelper.cs`](https://github.com/actions/runner/blob/55f52e57985ab40b2bce0e5747564787525abaae/src/Sdk/WorkflowParser/Conversion/PermissionsHelper.cs#L21-L50)
- The parser source checks every called job when it loads the workflow, before it evaluates any `if:`. It compares each job with the caller's grant, not with the called workflow's own top-level `permissions`. A called workflow can therefore keep `permissions: {}` at the top and ask for more in each job. [`ConvertToReferencedWorkflow`](https://github.com/actions/runner/blob/55f52e57985ab40b2bce0e5747564787525abaae/src/Sdk/WorkflowParser/Conversion/WorkflowTemplateConverter.cs#L114-L197)
- With the restricted default, the parser source allows only `contents: read` and `packages: read`. [`CreatePermissionsFromPolicy`](https://github.com/actions/runner/blob/55f52e57985ab40b2bce0e5747564787525abaae/src/Sdk/WorkflowParser/Conversion/PermissionsHelper.cs#L59-L83)
- The called workflow gets `github.token` and `secrets.GITHUB_TOKEN` automatically. [`github` context](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#github-context)

### What the facts rule out

- A caller that copies the current top-level `permissions: {}` and adds nothing to the calling job can't start any Flow.
- A Flow can't gain a permission in a release without a change to each Adopter's caller. The old caller fails on the new version.

This table shows the union that each Flow's jobs ask for today:

| Flow | Permissions the calling job must grant |
| --- | --- |
| `factory-spec` | `contents: read`, `issues: write`, `actions: write` |
| `factory-implement` | `contents: read`, `issues: write`, `pull-requests: read`, `actions: write` |
| `factory-pr-review` | `contents: read`, `issues: write`, `pull-requests: write`, `checks: read`, `statuses: read`, `actions: write` |
| `factory-address-review` | `contents: read`, `issues: write`, `pull-requests: write`, `actions: read` |
| `factory-closeout` | `contents: read`, `issues: write`, `pull-requests: write` |

The called jobs keep their own narrower permissions, so the union doesn't reach the Agent step.

## The called workflow's own version

### Facts

- Four `job` context properties describe the workflow file that defines the current job. [`job` context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#job-context), [changelog, September 3, 2026](https://blog.github.com/changelog/2026-09-03-github-actions-early-september-2026-updates/)

  | Property | Value in a called job |
  | --- | --- |
  | `job.workflow_repository` | The `owner/repo` that holds the called workflow |
  | `job.workflow_ref` | The full ref, such as `octo-org/octo-repo/.github/workflows/deploy.yml@refs/heads/main` |
  | `job.workflow_sha` | The commit SHA of the called workflow file |
  | `job.workflow_file_path` | The path from the repository root |

- GitHub documents this pattern for a called workflow that checks out its own source: `actions/checkout` with `repository: ${{ job.workflow_repository }}` and `ref: ${{ job.workflow_sha }}`. [Example usage](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#example-usage-of-job-context-workflow-identity)
- `github.workflow_ref` and `github.workflow_sha` don't change in a called job. The changelog says that the `job` values "diverge only for reusable workflows". [Changelog](https://blog.github.com/changelog/2026-09-03-github-actions-early-september-2026-updates/)
- The `job` context is available in step keys such as `run`, `env`, `with`, and `if`. It isn't available in `jobs.<job_id>.if`, `jobs.<job_id>.env`, or `concurrency`. [Context availability](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability)
- No default environment variable carries these values. `GITHUB_WORKFLOW_REF` and `GITHUB_WORKFLOW_SHA` match the `github` context. A step must map the `job` values into its `env`. [Default environment variables](https://docs.github.com/en/actions/reference/workflows-and-actions/variables#default-environment-variables)
- The OIDC token has the same facts in the claims `job_workflow_ref` and `job_workflow_sha`. [OIDC claims](https://docs.github.com/en/actions/reference/security/oidc#custom-claims-provided-by-github) A job needs `id-token: write` to request the token. [Required permission](https://docs.github.com/en/actions/reference/security/oidc#required-permission)
- The REST API lists each called workflow of a run in `referenced_workflows`, with `path`, `sha`, and an optional `ref`. [Workflow runs API](https://docs.github.com/en/rest/actions/workflow-runs#get-a-workflow-run) In existing runs in this organization, a call pinned by SHA has no `ref`. [Example run](https://api.github.com/repos/NerdIT-Tech/infra-terraform/actions/runs/52789298708)
- When npm resolves a git dependency, it turns the tag into a commit SHA and stores that SHA in the resolved URL. [`pacote` git fetcher](https://github.com/npm/pacote/blob/bfee61b9064f4eb108a8d225282295513c5f16d3/lib/git.js#L117-L140)

### What the facts rule out

- A called job doesn't need an input or an OIDC token to learn its version.
- `job.workflow_sha` and the commit in the Adopter's `package-lock.json` are both commit SHAs, so a job can compare them. A comparison of tag names fails when the caller pins by SHA.

## Location, context, and checkout

### Facts

- Reusable workflows live in `.github/workflows`. "Subdirectories of the `workflows` directory are not supported." [Creating a reusable workflow](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#creating-a-reusable-workflow) The call syntax is `{owner}/{repo}/.github/workflows/{filename}@{ref}`, with no other path form for another repository. [`jobs.<job_id>.uses`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_iduses)
- The `uses` value can't contain contexts or expressions. [Same section](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_iduses)
- `on` must include `workflow_call`. [Creating a reusable workflow](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#creating-a-reusable-workflow)
- The `github` context "is always associated with the caller workflow". [`github` context](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#github-context) The event payload, `GITHUB_SHA`, and `GITHUB_REF` are the caller's. [`workflow_call`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_call) In a called job, `github.repository`, `github.event`, `github.event_name`, `github.run_id`, and `github.workflow` therefore describe the Adopter's run.
- The `inputs` context in a called workflow holds what the caller passes in `with:`. [`inputs` context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#inputs-context)
- `actions/checkout` defaults `repository` to `${{ github.repository }}`. For that repository, it defaults to the ref and SHA of the event. [`action.yml`](https://github.com/actions/checkout/blob/f548e57e544e1ff5a4c46bf1e1b8685f8e4a348a/action.yml), [`input-helper.ts`](https://github.com/actions/checkout/blob/f548e57e544e1ff5a4c46bf1e1b8685f8e4a348a/src/input-helper.ts#L56-L82)
- GitHub doesn't follow a redirect for a reusable workflow. If the repository is renamed or moves to another owner, each call by the old name fails. [Access to reusable workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#access-to-reusable-workflows)
- The caller's Actions settings must allow the called workflow. [Same section](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#access-to-reusable-workflows)

### What the facts rule out

- A reusable workflow can't ship from a path outside `.github/workflows/`, such as a `workflows/` directory in the package.
- One directory can't hold two files with one name. In this repository, a dispatched caller and a reusable workflow can both be `factory-spec.yml` only if they're one file with both kinds of trigger.
- `node_modules/.bin/tsx run.ts <job>` doesn't work after a default checkout in an Adopter, because `run.ts` is at the root of the Factory base. In an Adopter, npm installs the base under `node_modules/`.
- `inputs.issue`, `inputs.pr`, and `inputs.review_run` are empty in a called workflow unless it declares them and the caller passes them.

## Local actions

### Facts

- `$/path/to/action` refers to "the same repository as the workflow or action that is currently running" at the running commit. In a called workflow, it "resolves to the called workflow's repository, not the calling workflow's repository". It needs no checkout and takes no `@ref`. [Using an action at the running commit](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#example-using-an-action-in-the-same-repository-as-the-workflow-at-the-running-commit-recommended)
- The runner source resolves `$/` from `job.workflow_repository` and `job.workflow_sha`. [`ActionManager.cs`](https://github.com/actions/runner/blob/55f52e57985ab40b2bce0e5747564787525abaae/src/Runner.Worker/ActionManager.cs#L189-L202)
- `$/` arrived on July 30, 2026. It needs runner 2.336.0 or later. [Changelog](https://blog.github.com/changelog/2026-07-30-reference-same-repository-actions-with-self-repository-syntax/)
- `./path/to/action` resolves against the checked-out workspace, "rather than the repository of the running workflow". [Using an action in the same repository](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#example-using-an-action-in-the-same-repository-as-the-workflow) The runner source joins the path to `github.workspace`. [`ActionManager.cs`](https://github.com/actions/runner/blob/55f52e57985ab40b2bce0e5747564787525abaae/src/Runner.Worker/ActionManager.cs#L699-L706)
- `$/` also works inside a composite action, for another action in the same repository. [`runs.steps[*].uses`](https://docs.github.com/en/actions/reference/workflows-and-actions/metadata-syntax#runsstepsuses)
- For a call from one workflow to another, both `./.github/workflows/<file>` and `$/.github/workflows/<file>` use the commit of the workflow that makes the call. [`jobs.<job_id>.uses`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_iduses)

### What the facts rule out

- After a default checkout, `uses: ./.github/actions/<name>` in a called workflow looks in the Adopter. It fails if the Adopter has no such action, and it runs the Adopter's code if it does.
- `{owner}/{repo}/<path>@<tag>` also works, but the tag is a literal that each release has to rewrite. `$/` has no such literal.

## Starting and queuing

### Start a workflow

- The dispatch endpoint takes the workflow file name in place of an ID. The workflow must declare `workflow_dispatch`. The token needs the Actions permission with write access. [Create a workflow dispatch event](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)
- `gh workflow run` accepts a name that ends in `.yml` or `.yaml`, resolves it in the target repository, and calls that endpoint. [`run.go`](https://github.com/cli/cli/blob/fea3a83c6647560cbab9245ac8c3056a7c78e646/pkg/cmd/workflow/run/run.go#L274-L330), [`shared.go`](https://github.com/cli/cli/blob/fea3a83c6647560cbab9245ac8c3056a7c78e646/pkg/cmd/workflow/shared/shared.go#L129-L175)
- The workflow file must exist on the default branch. [`workflow_dispatch`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch)
- Events that `GITHUB_TOKEN` causes don't start workflows, with exceptions: "`workflow_dispatch` and `repository_dispatch` events always create workflow runs." [Triggering a workflow from a workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow#triggering-a-workflow-from-a-workflow)

These facts rule out the following:

- The factory can't dispatch the called workflow. It dispatches the Adopter's caller by its file name, so the names in `shared/workflows.ts` become names that each Adopter's files must match, unless the base learns other names.
- A `GITHUB_TOKEN` label edit still starts nothing, which `shared/workflows.ts` already states.

### Concurrency

- `concurrency` is allowed on a calling job. [Supported keywords](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#supported-keywords-for-jobs-that-call-a-reusable-workflow) The parser source also accepts it at the top level of a called workflow and keeps it apart from the calling job's own setting, as `embedded-concurrency`. [`ReusableWorkflowJob.cs`](https://github.com/actions/runner/blob/55f52e57985ab40b2bce0e5747564787525abaae/src/Sdk/WorkflowParser/ReusableWorkflowJob.cs#L126-L138)
- A group covers one repository. By default, it holds one running and one pending item, and a newer pending item cancels the older one. `queue: max` lets up to 100 items wait, and it can't be combined with `cancel-in-progress: true`. [`concurrency`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#concurrency)
- `github.workflow` in a called workflow is the caller's name. If both files use it as the group with `cancel-in-progress: true`, the called workflow cancels its own caller. [Supported keywords, note](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#supported-keywords-for-jobs-that-call-a-reusable-workflow)
- Top-level `concurrency` can use the `github`, `inputs`, and `vars` contexts. [Context availability](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability)

These facts rule out the same group name in both files with `cancel-in-progress: true`. `factory-pr-review.yml` uses `true` today, so its group can't be copied into both files. The other four Flows use `false`. For that case, see [Unconfirmed points](#unconfirmed-points).

## Pinning and updates

### What each pin guarantees

- The `{ref}` in a call can be a SHA, a release tag, or a branch. If a tag and a branch share a name, the tag wins. "Using the commit SHA is the safest option for stability and security." [`jobs.<job_id>.uses`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_iduses)
- A tag "can be moved or deleted if a bad actor gains access to the repository". [Using third-party actions](https://docs.github.com/en/actions/reference/security/secure-use#using-third-party-actions)
- The tag of an immutable release is locked to its commit. It can't move, and it can't be deleted while the release exists. [Immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases) No release of this repository is immutable today: the [releases API](https://api.github.com/repos/NerdIT-Tech/software-factory/releases) returns `immutable: false` for each one, `v0.1.0` through `v0.5.1`.
- If the reference isn't a SHA, "Re-run all jobs" resolves it again, but "Re-run failed jobs" keeps the commit of the first attempt. [Re-running jobs](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#behavior-of-reusable-workflows-when-re-running-jobs)
- The policy that requires full-length SHA pins doesn't cover this case: "Reusable workflows can still be referenced by tag." [Actions policy settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)
- The `actions.lock` file doesn't pin a call to a reusable workflow. The actions inside a called workflow are covered by the lockfile of the repository that defines it. [Dependency lockfiles](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles)
- For an npm git dependency, a tag in `package.json` resolves to a commit, as [the version section](#the-called-workflows-own-version) describes. When npm clones a dependency at a locked SHA, it fails if the clone has a different commit. npm skips its integrity hash for git dependencies. [`pacote` git fetcher](https://github.com/npm/pacote/blob/bfee61b9064f4eb108a8d225282295513c5f16d3/lib/git.js#L43-L64), [commit check](https://github.com/npm/pacote/blob/bfee61b9064f4eb108a8d225282295513c5f16d3/lib/git.js#L282-L291)

### What Dependabot updates

| Pin | Dependabot's behavior | Source |
| --- | --- | --- |
| Reusable workflow at a version tag | Updates it to the newest version tag | [`update_checker.rb`](https://github.com/dependabot/dependabot-core/blob/fab0c91f964bc7da6005aaefc9d69c2f670efc07/github_actions/lib/dependabot/github_actions/update_checker.rb#L265-L309) |
| Reusable workflow at a SHA that a tag points to | Updates it to the commit of the newest version tag, and updates a version comment on the same line | [`update_checker.rb`](https://github.com/dependabot/dependabot-core/blob/fab0c91f964bc7da6005aaefc9d69c2f670efc07/github_actions/lib/dependabot/github_actions/update_checker.rb#L400-L413), [Dependabot caveats](https://docs.github.com/en/actions/reference/security/secure-use#using-dependabot-version-updates-to-keep-actions-up-to-date) |
| Reusable workflow at a SHA with no tag | Updates it to the latest commit, which can differ from the latest release | [Dependabot caveats](https://docs.github.com/en/actions/reference/security/secure-use#using-dependabot-version-updates-to-keep-actions-up-to-date) |
| `./` and `$/` references | Ignores them | [`constants.rb`](https://github.com/dependabot/dependabot-core/blob/fab0c91f964bc7da6005aaefc9d69c2f670efc07/github_actions/lib/dependabot/github_actions/constants.rb) |
| npm `github:owner/repo#v1.2.3` | Updates the tag to the newest version tag | [`update_checker.rb`](https://github.com/dependabot/dependabot-core/blob/fab0c91f964bc7da6005aaefc9d69c2f670efc07/npm_and_yarn/lib/dependabot/npm_and_yarn/update_checker.rb#L539-L577) |
| npm `github:owner/repo#<sha>` | Does nothing. The [specification for a commit ref](https://github.com/dependabot/dependabot-core/blob/fab0c91f964bc7da6005aaefc9d69c2f670efc07/npm_and_yarn/spec/dependabot/npm_and_yarn/update_checker_spec.rb) expects the current version back | [`update_checker.rb`](https://github.com/dependabot/dependabot-core/blob/fab0c91f964bc7da6005aaefc9d69c2f670efc07/npm_and_yarn/lib/dependabot/npm_and_yarn/update_checker.rb#L556-L561) |

- GitHub announced version updates for reusable workflows, by SHA or by tag, on March 13, 2023. [Changelog](https://blog.github.com/changelog/2023-03-13-dependabot-updates-support-reusable-workflows-for-github-actions/)
- Dependabot counts each reusable workflow file as its own dependency, even when several files come from one repository. [`file_parser.rb`](https://github.com/dependabot/dependabot-core/blob/fab0c91f964bc7da6005aaefc9d69c2f670efc07/github_actions/lib/dependabot/github_actions/file_parser.rb#L168-L179) By default, it opens one pull request for each dependency. [`groups`](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#groups--)
- A multi-ecosystem group combines updates from several ecosystems into one pull request. [Multi-ecosystem updates](https://docs.github.com/en/code-security/concepts/supply-chain-security/multi-ecosystem-updates)

These facts rule out the following:

- By default, one release of the base can't reach an Adopter as one Dependabot pull request. It arrives as up to five workflow updates and one npm update, so the versions differ until all of them merge.
- An npm dependency pinned by commit SHA gets no Dependabot update at all.

## Conflicts with this repository's rules

- **R-FACTORY-001, "Why" section.** It says that a reusable workflow that the package ships "lives outside `.github/`". GitHub can't call a workflow from there. The first MUST rule also exempts this repository's `.github/` from the ban on names, and that exemption would then cover the shipped workflows.
- **R-FACTORY-001, pin rule.** It says that a commit hash isn't a valid pin for the npm dependency, which fits Dependabot's behavior. GitHub recommends a SHA for a reusable workflow. The SHOULD rule asks for a pinned tag.
- **R-FACTORY-003, one-line `run:` rule.** It requires `node_modules/.bin/tsx run.ts <job>`, `npm run <script>`, or `npm ci`. The first form needs the base at the root of the workspace, which a default checkout in an Adopter doesn't give.
- **R-FACTORY-003, action tiers.** No tier matches a `$/` reference or a reusable workflow in this repository. `tierOf` in `shared/workflow-rules.ts` accepts only `./.github/actions/` for a local action, and only the organization's `.github` repository for a tag pin.

## Unconfirmed points

No primary source settles these points. Each one names the live test that would.

1. **Environment variables in a called job.** The docs say that `vars` comes from the caller's repository, and that a job gets the variables of the environment it references. No page joins the two for a called workflow. Test: call a job with `environment: factory-publish` from a second repository, and print an environment-only variable.
2. **`required: true` with `secrets: inherit`.** The parser source skips the check at load time, and its comment says that a later step validates inherited secrets. Test: declare a required secret, inherit, and leave the secret out of the Adopter.
3. **What a permission error looks like.** The parser source shows an error, not a silent reduction. Whether the run appears as a startup failure, and whether a dispatch still reports success, isn't documented. Test: call a workflow that asks for `issues: write` from a job that grants `issues: read`.
4. **The format of `job.workflow_ref` for a tag and for a SHA.** The docs show this property only for a branch. The likely values end in `@refs/tags/v1.2.3` and `@<sha>`. Test: print the value from one call of each kind.
5. **The same concurrency group in both files with `cancel-in-progress: false`.** The docs cover only `true`. The called workflow could wait for a group that its own caller holds. Test: use one group name in both files, and watch whether the run waits, fails, or continues.
6. **What a top-level `concurrency` in a called workflow holds.** The parser source keeps the setting, but the docs don't say whether the group covers all the called jobs until the last one ends, or whether a canceled wait cancels the caller's other jobs. Test: start two callers whose called workflow sets the group, and compare the order of the jobs.
7. **A Dependabot update of this package.** The source supports a `github:` dependency at a `v` tag, and it supports grouping. No test shows both pins moving in one pull request for this package. Test: enable Dependabot in an Adopter that is one release behind, with a multi-ecosystem group.
