# What breaks when devcontainer-features moves to the current release

Research for issue #408, which belongs to #406. The question: what breaks or changes silently when `NerdIT-Tech/devcontainer-features` moves from its vendored copy of the Factory base in `.sandcastle/` to the current release?

This page reports facts. It doesn't decide how to migrate, which [How devcontainer-features switches to a release](https://github.com/NerdIT-Tech/software-factory/issues/414) owns.

- **Compared:** `devcontainer-features` at [`45ff8a0`](https://github.com/NerdIT-Tech/devcontainer-features/commit/45ff8a0e72c4fc961fe149e3248bf6e23181b478), the head of `main`, with this repository at [`v0.5.1`](https://github.com/NerdIT-Tech/software-factory/commit/8aa6c6ecc18ea8b593d0fb478be5daf09b261660), the latest release on 2026-12-31. The 0.5.2 release pull request (#382) is open and isn't covered.
- **Method:** the tests ran in a scratch clone. Nothing in `devcontainer-features` changed.
- **Issue numbers:** #382, #406, #408, and #414 are in this repository. Every other number is in `devcontainer-features`.

## Short answer

The Repository config needs few edits. With only its import paths fixed, `config.ts` typechecks and loads. After edits to three `commitTypes` keys, one `spec.templates` key, and the tests that depend on them or on the title format, all 67 of its tests pass. The larger gaps are in the workflows, in the pull request title, and in the open issues.

These changes fail silently:

1. **Issue types.** The config still keys on the labels `bug`, `documentation`, and `enhancement`. No Issue type matches, so every pull request gets the type `feat` and every issue gets the full Spec template. No job or typecheck reports it. The repository's own tests do.
2. **Untyped issues.** 23 of the 24 open issues have no Issue type. Even with corrected keys, a queued bug with no Issue type becomes a `feat` pull request.
3. **Finished Parents and Parked issues.** The current workflows never run `implement:settle` or `wake`. A Parent whose Stories are all closed stays open, and an issue that a usage limit parked stays parked.
4. **Specs that edit the vendored base.** Four Candidates (#86, #90, #99, and #109) list files under `.sandcastle/`. Nothing stops a person from queuing one after that directory is gone.
5. **Workflow safety checks.** The vendored tests check this repository's own factory workflows for leaked credentials. The packaged tests check only the base's workflows, so the checks stop and nothing reports it.
6. **Rules and updates that point at `.sandcastle/`.** Two ADRs stop applying to the base, one ADR check reports nothing, and Dependabot proposes no new release.
7. **The writing Skill.** The new base turns off every Skill in the checkout, so an agent can't load `google-tech-writing`, which `AGENTS.md` tells it to run.

One loud failure needs a decision before the first pull request. The local copy starts each pull request title with the issue number, and that change never reached this repository. A required check rejects the base's titles, and the Repository config has no field that changes them.

## Table of differences

"Loud" means that a job, a check, or a test fails. "Silent" means that nothing reports the change. An "agent" can make a change only outside `.github/workflows/`. Every path in the table that a migration edits, except `scripts/`, docs outside `docs/adrs/`, `CONTRIBUTING.md`, `GLOSSARY.md`, and `.gitignore`, is a human-review path, so a person also approves it.

| # | Difference | Fails | Who acts |
| --- | --- | --- | --- |
| 1 | `commitTypes` and `spec.templates` key on labels, and the base reads Issue types | Silent in the factory, loud in `config.test.ts` | Agent |
| 2 | 23 of 24 open issues have no Issue type | Silent | Person, or an agent that has triage access |
| 3 | Pull request titles lose the `#<issue>` prefix | Loud: the required check `Lint PR title / Lint PR title` | Person for the workflow, or an agent for a change in the base |
| 4 | `FakeHost` pull request records are read-only | Loud: one type error in `config.test.ts` | Agent |
| 5 | The package has no `tsc` and no `@types/node` for its user | Loud: the typecheck can't start | Agent |
| 6 | All five workflows install and run `.sandcastle/` | Loud when the directory is gone | Person |
| 7 | `factory-spec.yml` doesn't upload `related-issues.md` | Loud: every spec run fails | Person |
| 8 | `factory-closeout.yml` can't write to pull requests | Loud on a reviewed agent pull request, silent on every other one | Person |
| 9 | `factory-implement.yml` has no `closed` or `schedule` trigger and no `settle` or `wake` job | Silent | Person |
| 10 | `factory-spec.yml` gives `spec:fetch` only `issues: read` | Loud, but only for a Parent whose Stories have moved on | Person |
| 11 | No workflow uploads the run summary | Visible: a note in each implementer pull request | Person |
| 12 | The `v0.5.1` workflows pin older versions of two actions than `devcontainer-features` does | Silent, if a person copies them | Person |
| 13 | Five open Specs name `.sandcastle/` files | Silent | Person |
| 14 | The workflow credential checks no longer cover `devcontainer-features` | Silent | Agent for a test, person for a workflow |
| 15 | `mise` tasks, the setup wizard, and ADR checks name `.sandcastle/` | Mostly loud | Agent |
| 16 | ADR globs, Dependabot, and docs name `.sandcastle/` | Silent | Agent |
| 17 | The checkout's Skills are off in every run | Silent | Agent |
| 18 | Reviews add hidden shadow comments, and Specs add `scope:` labels | Neither: new behavior | No one |

No difference needs an organization owner. The organization already has the Issue types `Task`, `Bug`, `Feature`, and `Docs`, and the switch needs no new environment, secret, or variable.

## Repository config

### What the test did

The scratch clone had no `.sandcastle/`. Its `.factory/package.json` pointed at a tarball from `npm pack` of `v0.5.1`, and the three `.factory/*.ts` files imported from `@nerdit-tech/software-factory/contract` and `@nerdit-tech/software-factory/testing`. Nothing else changed.

| Check | Vendored copy | `v0.5.1`, imports fixed |
| --- | --- | --- |
| Typecheck of `config.ts` | Passes | Passes |
| Typecheck of `.factory/**/*.ts` | Passes | One error |
| `config.test.ts` | Passes | 57 pass, 8 fail |
| `codeowners.test.ts` | Passes | 2 pass |

The git dependency `github:NerdIT-Tech/software-factory#v0.5.1` also installs with `npm install` and with `npm ci`, without an SSH key.

### `commitTypes` and `spec.templates`

The config maps [`bug`, `documentation`, and `enhancement`](https://github.com/NerdIT-Tech/devcontainer-features/blob/45ff8a0e72c4fc961fe149e3248bf6e23181b478/.factory/config.ts#L296) to commit types and [`bug`](https://github.com/NerdIT-Tech/devcontainer-features/blob/45ff8a0e72c4fc961fe149e3248bf6e23181b478/.factory/config.ts#L305) to the bug template. The base compares each key with the Issue type name by [strict equality](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/shared/issue.ts#L163), so `bug` doesn't match `Bug` (R-FACTORY-004). Both fields still hold pairs of strings, so the typecheck passes.

The implement Flow ran on the fake host with the unmodified config, and then with the keys `Bug`, `Docs`, and `Feature`:

| Issue type | Label | Type with the current keys | Type with corrected keys |
| --- | --- | --- | --- |
| `Bug` | `bug` | `feat` | `fix` |
| `Docs` | `documentation` | `feat` | `docs` |
| `Feature` | `enhancement` | `feat` | `feat` |
| None | `bug` | `feat` | `feat` |

`defaultCommitType` is `feat`, which hides the mismatch. A wrong type matters after a merge, because release-please reads it: the changelog lists a bug fix released as `feat` as a feature. Every Feature is below 1.0.0 today, so both types still give a patch release. From 1.0.0, `feat` gives a minor release instead.

`setup/issue-types.ts` in the base [reports a key that no Issue type matches](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/setup/issue-types.ts#L58), but only the setup wizard runs it.

### Everything else in the config

No other field is rejected or read differently. The `trust` field is new and optional. `tiers.humanReview` lists `.sandcastle/`, which matches nothing after the directory is gone. `.github/CODEOWNERS` has the same entry, and `codeowners.test.ts` fails if only one of the two is removed.

## Tests

`.factory/*.test.ts` runs against the current `testing.ts`. These are the exact failures with only the import paths fixed.

Typecheck:

```text
.factory/config.test.ts(367,17): error TS2540: Cannot assign to 'author' because it is a read-only property.
```

[The test assigns `host.pr(pr).author`](https://github.com/NerdIT-Tech/devcontainer-features/blob/45ff8a0e72c4fc961fe149e3248bf6e23181b478/.factory/config.test.ts#L367), and [the published record is read-only](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/testing.ts#L49) since 0.5.0. The test still passes at run time, and `addPr` accepts an `author`.

Test run:

| Failing test | Expected | Got |
| --- | --- | --- |
| A Feature change takes the Feature id | `feat(widget-cache): #1 change the widget cache` | `feat(widget-cache): change the widget cache` |
| A bug takes fix | `fix(widget-cache): #1 change the widget cache` | `feat(widget-cache): change the widget cache` |
| A documentation issue takes docs | `docs(docs): #1 change the widget cache` | `feat(docs): change the widget cache` |
| A new Feature with its release entry takes the new id | `feat(gizmo): #1 change the widget cache` | `feat(gizmo): change the widget cache` |
| A tooling change takes ci | `feat(ci): #1 change the widget cache` | `feat(ci): change the widget cache` |
| A dev environment change takes devcontainer | `feat(devcontainer): #1 change the widget cache` | `feat(devcontainer): change the widget cache` |
| A dependabot change takes deps | `feat(deps): #1 change the widget cache` | `feat(deps): change the widget cache` |
| Gives a bug the bug Spec template | Stage `Specced` | Stage `Respeccing` |

Seven failures come from the missing issue number, and two of those seven also have the wrong type. The eighth comes from the `bug` template key. After a scratch edit that corrected the keys, passed Issue types in place of labels, and dropped `#1` from the expected titles, all 67 tests passed.

The tests script raw replies, such as `<specs>` and `<promise>COMPLETE</promise>`. They still work, but `testing.ts` says that [the format of a raw reply can change in any release](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/testing.ts).

The base lists `typescript` and `@types/node` as development dependencies, so an install of the package brings `tsx` but neither of those. The `tsconfig.json` that covers `.factory/` is in `.sandcastle/`. `.factory/` therefore needs its own copies of all three before a typecheck can run.

## Local changes that never reached this repository

One change is missing: the issue number in the pull request title.

The base was extracted from commit `63031e7` on 2026-12-06. Since then, one commit changed `.sandcastle/`: [`b492f9c`](https://github.com/NerdIT-Tech/devcontainer-features/commit/b492f9c4759703e232b33f544267e11a7f5c29ab) (pull request 121 there) on 2026-12-28. It changed `implement/pr-body.ts`, `implement/jobs.ts`, and `test/implement.test.ts`, so that [`prTitle`](https://github.com/NerdIT-Tech/devcontainer-features/blob/45ff8a0e72c4fc961fe149e3248bf6e23181b478/.sandcastle/implement/pr-body.ts#L24) writes `type(scope): #123 subject`. [The base's `prTitle`](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/implement/pr-body.ts#L25) takes no issue number, and no commit in this repository's history adds one.

A comparison with this repository's extraction commit `d1bda5f` shows no other lost code. The remaining differences are path changes for the new root, the lockfile, the package manifest, and `repo-agnostic.test.ts`, which the extraction rewrote on purpose. Compared with `v0.1.0`, the result is the same.

Why the title matters:

- `conventional-commits.yml` calls a [shared workflow](https://github.com/NerdIT-Tech/devcontainer-features/blob/45ff8a0e72c4fc961fe149e3248bf6e23181b478/.github/workflows/conventional-commits.yml#L60) whose default subject pattern is `^#[0-9]+.*$`.
- The ruleset `main required checks` requires `Lint PR title / Lint PR title`.
- The label `no-issue-required` skips the check. The factory doesn't add that label.
- `RepoConfig` has no field for the title. The title changes only in the base, in the check, or by hand on each pull request.

## Workflows

The `v0.5.1` workflows need no new secret, variable, or environment. Everything that they read already exists:

| Name | Kind | Where it is |
| --- | --- | --- |
| `CLAUDE_CODE_OAUTH_TOKEN` | Secret | Environment `factory-agent` |
| `FACTORY_APP_PRIVATE_KEY` | Secret | Environment `factory-publish` |
| `FACTORY_APP_ID` | Variable | Environment `factory-publish` |
| `FACTORY_APP_SLUG` | Variable | Repository |

The GitHub App's registration grants write access to contents, issues, and pull requests, which is what the push jobs use.

These are the differences between the two sets of five files, apart from paths:

| File | What `v0.5.1` adds | What happens with the old file and the new base |
| --- | --- | --- |
| `factory-implement.yml` | The triggers [`closed` and `schedule`](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/.github/workflows/factory-implement.yml#L42), the `EVENT_ACTION` input of `gate`, and the jobs `settle` and `wake`, which need `issues: write`. `wake` also needs `actions: write`. | Silent. No Parent closes on its own and no Parked issue restarts. A queued issue whose Blocker closes waits until something else starts the workflow. |
| `factory-spec.yml` | [`related-issues.md`](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/.github/workflows/factory-spec.yml#L111) in the `spec-issue` artifact, and `issues: write` for `fetch` | Loud. `spec:agent` stops with `ENOENT: no such file or directory` for `related-issues.md`, which a scratch run confirmed. The first failure retries once, and the second moves the issue to Blocked. |
| `factory-closeout.yml` | [`pull-requests: write`](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/.github/workflows/factory-closeout.yml#L35), and a run for every pull request from the repository, not only an agent's | For an agent pull request, the labels move first. The job then fails when it posts the comparison. For any other pull request, the job is skipped and no comparison exists (R-FACTORY-008). |
| `factory-implement.yml`, `factory-spec.yml`, `factory-pr-review.yml`, `factory-address-review.yml` | An upload of `run-summary.json` | No failure. The implementer's pull request says that the factory couldn't check which Skills the run loaded (R-FACTORY-006). |

`devcontainer-features` pins newer versions of two actions than `v0.5.1` does: `jdx/mise-action` 5.6.2 against 5.5.0, and `actions/create-github-app-token` 3.5.0 against 3.4.0. A person who copies the files lowers both.

A straight copy doesn't run either. The `v0.5.1` workflows [run from this repository's own checkout](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/README.md): `npm ci` at the root, then `node_modules/.bin/tsx run.ts <job>`. `devcontainer-features` has no `package.json` at its root. In the scratch clone, `.factory/node_modules/.bin/software-factory <job>` ran `gate` from the root and loaded `.factory/config.ts`. The agent jobs also add `.sandcastle/node_modules/.bin` to `PATH` to find `claude`, which is in `.factory/node_modules/.bin` after the switch.

Two other needs are already met. The base needs Node 22.13 or later, and the workflows and `.mise.toml` ask for Node 22. The base needs GitHub CLI 2.94.0 or later, and this repository's own workflows use the same `ubuntu-latest` runner.

A run whose Role contract names a third-party Skill, such as the implementer's, now fetches it from GitHub at a pinned commit. If that fetch fails, the run fails.

### Checks that stop

The vendored [`test/workflows.test.ts`](https://github.com/NerdIT-Tech/devcontainer-features/blob/45ff8a0e72c4fc961fe149e3248bf6e23181b478/.sandcastle/test/workflows.test.ts#L13) reads the workflows of `devcontainer-features`. It checks that each agent job holds one secret and no write permission, that every secret comes from an environment, and that only two Flows create the push token. `mise run check` runs it on every pull request.

[The packaged version](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/test/workflows.test.ts#L27) reads the base's own workflows, and neither public entry point exports the checks. The base also finds a job in a workflow by [the text `run.ts <job>`](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/shared/manifest.ts#L252), so it doesn't recognize a step that runs `software-factory <job>`.

## Labels, markers, and open issues

`LABELS` is identical in both versions, and `devcontainer-features` has every label in it. The only new labels are `scope: <scope>`. The spec Flow creates each one on demand. Reviews and closeouts add hidden comments that record the shadow verdict and its comparison.

No pull request is open, and no branch other than `main` exists, so nothing is in progress. No issue is queued, waiting for a Spec, or parked.

Twelve open issues carry a factory label:

| Issues | Label | Effect of the switch |
| --- | --- | --- |
| #86, #90, #99, and #109 | `agent: candidate` | Each Spec's "Files" section lists `.sandcastle/` files, which now belong to this repository. |
| #89, #93, #96, and #97 | `agent: candidate` | The Spec stays valid in form. #89 is a bug with no Issue type, so it becomes `feat`. |
| #102 | `agent: blocked` | Its Spec refactors the vendored base, as #99 does. |
| #54, #98, and #101 | `agent: blocked` | The specifier failed twice. Nothing changes until a person acts. |

Every Candidate has an "Acceptance criteria" section and a `spec-base` marker, which are what the new base looks for. None has a Blocker or a sub-issue. If a person queues #86, #90, #99, or #109 after the switch, no preflight check compares its files with the checkout. The implementer can stop with `SPEC_STALE`, but only its own judgment decides that.

Only #86 has an Issue type, `Feature`. Of the open issues with no Issue type, #89, #126, #127, #128, and #129 carry `bug`, and #54 and #127 carry `documentation`.

A new rule applies to the queue: a person has to add the `agent: implement` label, and [a later edit to the issue withdraws that approval](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/implement/approval.ts#L28). The refusal posts a comment, so it isn't silent.

Four open issues in `devcontainer-features` already plan parts of the switch: #108 (reusable workflows), #110 (the extraction), #111 (the switch, which still names `v0.1.0`), and #112 (new ids for its factory rules).

## References to `.sandcastle/`

This table leaves out `.sandcastle/` itself and the five factory workflows.

| File | Lines | What happens when the directory is gone |
| --- | --- | --- |
| `.factory/config.ts`, `config.test.ts`, `codeowners.test.ts` | 4, 10, 280; 12; 10 | Loud. The imports fail. |
| `.factory/package.json`, `package-lock.json` | 5; 8, 11, 14, 32 | The dependency path points at nothing. |
| `.mise.toml` | 101, 102, 107, 109, 112, 114, 119 | Loud. `factory-install` runs `npm ci` with no lockfile, so `mise run check` fails. CI, the implementer, and the addresser all run that command. |
| `.github/CODEOWNERS` | 8 | Silent on its own. The test fails only if `config.ts` doesn't match. |
| `.github/dependabot.yml` | 22 | Silent on a pull request. Its npm entry also has `open-pull-requests-limit: 0`, which turns off version updates, so no pull request proposes a new release of the base. |
| `docs/adrs/0007-factory-door-rules.md` | 3, 13, 14, 24, 26 | Mixed. The glob matches nothing, the `rg` check prints no failure for a missing directory, and the `npm run` check fails. |
| `docs/adrs/0008-feature-tests-run-in-ci.md` | 3, 21 | Mixed. The glob matches nothing, and the `grep` check prints `FAIL` for a missing file. |
| `scripts/discover-features.sh` | 14, 76 | Harmless. `.factory/*` is in the same pattern, so a version bump still tests no Feature. |
| `scripts/test/discover-features.test.sh` | 117, 127, 132 | Harmless. The paths are fixture text. |
| `.github/workflows/test-features.yml` | 40 | A stale comment, which only a person can edit. |
| `.gitignore` | 15 | Harmless. The `node_modules/` line covers `.factory/`. |
| `AGENTS.md`, `CONTRIBUTING.md`, `GLOSSARY.md`, `docs/ci-cd-design.md` | 9, 33, 37, 41; 92; 34; 108, 157 | Silent. Agents read `AGENTS.md` and are sent to prompts that aren't there. |

Other text goes stale without naming the directory:

- `GLOSSARY.md` line 58 says that a rule picks the Spec template from a Candidate's labels.
- `docs/adrs/0007` and `0008` have the ids `R-FACTORY-001` and `R-FACTORY-002`, which name different rules in this repository. Issue #112 there covers the new ids.
- `AGENTS.md` tells agents to run the `google-tech-writing` Skill. The base [turns off every Skill in the checkout](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/shared/skills.ts), and a scratch call confirmed that it finds this one through the `.claude/skills` symbolic link. An agent can still read the file, and every role loads the base's own `writing-standard` Skill.

The setup wizard in `v0.5.1` also [calls `.sandcastle/` paths](https://github.com/NerdIT-Tech/software-factory/blob/8aa6c6ecc18ea8b593d0fb478be5daf09b261660/setup/wizard.sh#L248), so its label and Issue type stages fail for a user of the package. The map already tracks that fix separately.

## What this research didn't check

- **No live run.** The Flows ran on the fake host. No workflow ran on GitHub with the new base, and no model ran.
- **Actions settings.** The repository's and the organization's Actions permissions returned `403`, so the default token permission and any allowed-actions list are unknown.
- **Ruleset bypass.** The API didn't show who can bypass the `main` ruleset.
- **Secret values.** The API lists names only. Whether each secret still works is unknown. The latest review run skipped its agent job, and the latest address run was on 2026-12-06.
- **The App's installation.** The App's registration shows its permissions. The permissions that the installation accepted weren't readable.
- **`zizmor`, `actionlint`, and `mise run check`.** They didn't run on a switched copy. `yamllint` passed with the package installed in `.factory/`.
- **The setup wizard.** It didn't run, because it can change the repository. The statement about it comes from its source.
