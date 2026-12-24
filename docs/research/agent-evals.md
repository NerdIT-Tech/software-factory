# How agent evals can run within the factory's limits

This page answers [issue #251](https://github.com/NerdIT-Tech/software-factory/issues/251) for the map in [issue #250](https://github.com/NerdIT-Tech/software-factory/issues/250). It records facts and options. A person decides between the options in later tickets.

The facts date from 2026-12-24, at commit `08390e2`. They come from the Claude Code documentation, the Claude support site, the `--help` output of the `claude` CLI, and this repository. No model ran for this research.

## Short answer

- All three ways can run with the credential that the factory already holds, and each run then draws from the same subscription limits as the factory's own work. For `claude plugin eval`, the documentation implies this but doesn't name the token.
- **`claude -p`** is what the factory runs today, through Sandcastle. It tests a whole Factory role with the production prompt, Skills, permissions, and model. The factory would need to write the case format, the repeats, and the graders.
- **`claude plugin eval`** has cases, repeats, graders, a baseline, and a threshold built in. It suits a Skill that the base owns. It doesn't run a Role contract the way that production does, it has no custom-code graders, and its baseline is "no plugin", not "the previous version".
- **The Agent SDK** runs the same Claude Code binary from TypeScript. It has no eval suite either, and it would add a second runner beside Sandcastle.
- In CI, each way fits R-FACTORY-003 only behind a `run.ts` job whose manifest credential is `agent`. No such job exists for evals.
- The repository has real material: 27 merged agent pull requests that each trace to a Spec, 177 run summaries, and deterministic checks that can work as graders. It has no eval suite.

## Comparison

| Question | `claude -p` | `claude plugin eval` | Agent SDK |
| :- | :- | :- | :- |
| Credential | `CLAUDE_CODE_OAUTH_TOKEN` or an API key. `--bare` needs an API key. | The same authentication as a normal session. | An API key in the quickstart. A plan sign-in also works. |
| Usage limits | Plan limits with the token. API billing with a key. | Plan limits or API billing. Three runs for each arm by default, plus judge calls. | Plan limits or API billing. |
| Isolation | Only what the caller sets up. | A temporary home, workspace, and configuration for each run. | Only what the caller sets up. |
| Grading | None built in. The caller grades the output. | Six grader types, weights, a baseline, and a threshold. | None built in. The caller grades the messages. |
| R-FACTORY-003 | Fits behind an `agent` job. | Fits behind an `agent` job, not as a bare `run:` line. | Fits behind an `agent` job. |
| R-FACTORY-006 | Fits now through `grantSkills`. | Fits for base-owned Skills. Third-party Skills need extra setup. | Needs the same setup as `grantSkills`, passed as options. |

The sections that follow give the source for each cell.

## Credentials and usage limits

### Confirmed

- `claude setup-token` creates a one-year token for CI. Claude Code reads it from `CLAUDE_CODE_OAUTH_TOKEN`, and it authenticates with the subscription ([Authentication](https://code.claude.com/docs/en/authentication.md#generate-a-long-lived-token)).
- When a plan sign-in authenticates the run, `claude -p` and the Agent SDK draw from the subscription's limits. A separate Agent SDK allowance was announced and then paused ([Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)).
- Max, Ultra, and Team plans include monthly API credits, which cover `claude -p` and the Agent SDK only when a linked Console API key authenticates the run. Free, Pro, and Enterprise plans aren't eligible ([Monthly API credits](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans)).
- If `ANTHROPIC_API_KEY` is set, `claude -p` always uses it instead of the subscription ([Environment variables](https://code.claude.com/docs/en/env-vars.md)).
- The session and weekly limits are shared across all models, and usage counts against both at once. When a limit is reached, Claude Code blocks requests until the reset ([Error reference](https://code.claude.com/docs/en/errors.md#youve-hit-your-session-limit)). A cheaper model therefore doesn't avoid these two limits.
- Plan limits "assume ordinary, individual usage of Claude Code and the Agent SDK" ([Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance.md)).
- Dollar figures such as `total_cost_usd` are client-side estimates, not billing data ([Track cost and usage](https://code.claude.com/docs/en/agent-sdk/cost-tracking.md)). The `--max-cost-usd` flag of `claude plugin eval` caps that estimate, not plan usage ([Test plugins with evals](https://code.claude.com/docs/en/plugin-evals.md#command-options)).
- The factory caps each run by role: 40 turns and $3 for the specifier and the first review, 30 turns and $2 for a later review, 30 turns and $1 for the addresser, and 150 turns and $15 for the implementer (`shared/role.ts:50-80`).

### What a run uses today

This table sums up the 33 run summaries among the latest 100 workflow artifacts on 2026-12-24. Token columns show the median.

| Role | Runs | Turns, lowest to highest | Output tokens | Cache read tokens | Cache write tokens |
| :- | -: | :- | -: | -: | -: |
| Specifier | 12 | 6 to 13 | 7,913 | 217,775 | 32,201 |
| Implementer | 5 | 12 to 42 | 15,051 | 801,157 | 64,309 |
| Reviewer | 13 | 2 to 7 | 3,193 | 210,371 | 29,349 |
| Addresser | 3 | 2 to 9 | 1,951 | 235,012 | 9,585 |

### Inferences

- Evals that use the factory's token compete with the factory's own runs, so a large suite can stop queued work until a reset. The factory doesn't park issues on a usage limit yet (`GLOSSARY.md`, "Parked").
- A comparison of two prompt versions with three runs each costs six agent runs for each case. Ten specifier cases are 60 runs, five times the specifier sample in the table.
- An API key separates eval spend from the subscription, but it adds a second model credential. `shared/role.ts:6-7` calls the token "the only secret that an agent job may hold".

## `claude -p`

### Confirmed

- The factory already uses it. Sandcastle builds the command `claude --print --verbose ... --output-format stream-json --model ...` (`node_modules/@ai-hero/sandcastle/dist/chunk-JD3BLYJH.js:1363`, version 0.18.0), and `shared/real-host.ts:362-372` passes the role's model, effort, turn limit, budget, permissions, and settings.
- `realHost` accepts a `runAgent` function (`shared/real-host.ts:33-34`), so a caller can replace the runner.
- **Isolation:** without `--bare`, `claude -p` loads the hooks, Skills, plugins, MCP servers, and `CLAUDE.md` files that an interactive session loads ([Run Claude Code programmatically](https://code.claude.com/docs/en/headless.md#start-faster-with-bare-mode)). `--bare` skips them, but it never reads `CLAUDE_CODE_OAUTH_TOKEN` ([Authentication](https://code.claude.com/docs/en/authentication.md#generate-a-long-lived-token)).
- The factory runs with no sandbox (`shared/real-host.ts:451`). It drops user settings with `--setting-sources project,local` (`shared/skills.ts:103`) and turns off the Skills that the run doesn't name (`shared/skills.ts:138-153`).
- **Grading:** `--output-format json` returns the result, the session ID, usage, and an estimated cost, and `--json-schema` returns validated structured output ([Run Claude Code programmatically](https://code.claude.com/docs/en/headless.md)). Nothing scores the result.

### Inferences

- An eval that calls `agentRequest` and `realHost().agent` tests what production runs. An eval that builds its own `claude -p` command can drift from it.
- `loadPrompt` reads prompts from the base that contains the code (`shared/prompt.ts:23`). To compare two prompt versions, an eval needs two checkouts of the base or a new parameter.
- A clean `CLAUDE_CONFIG_DIR` and a new checkout for each run would keep runs apart. The factory gets this on a GitHub-hosted runner, not on a person's machine.

## `claude plugin eval`

Unless a bullet cites another source, the source is [Test plugins with evals](https://code.claude.com/docs/en/plugin-evals.md).

### Confirmed

- It needs Claude Code 2.1.269 or later. The base pins 2.1.337 (`package.json`), and that version's `--help` lists the command.
- **Cases:** a case is a directory under `evals/` with a prompt and at least one grader. A Bash `scaffold_script` can create files or a git repository, but only with `--scaffold`, and it has 120 seconds.
- **Credential:** it uses the same authentication as a normal session. The CI section names `ANTHROPIC_API_KEY` or cloud provider variables as examples and links to the authentication page.
- **Usage:** each case runs three times with the plugin and three times without it by default. Each `llm` or `baseline` grader adds three short judge calls for each run. If a run ends on a usage limit, it scores 0 without grading, and the command exits non-zero.
- **Isolation:** each run is a `claude -p` child process with a temporary home, working directory, and configuration. Personal and project configuration don't load, including `CLAUDE.md` and `.claude/` in the workspace. The agent can't read the eval directory. When a run grants Bash, commands run in the operating system sandbox, and the run is refused if no sandbox is available. On Linux, the sandbox needs `bubblewrap` and `socat`.
- **Grading:** `regex`, `tool_used`, `tool_order`, and `file_exists` need no model. `llm` and `baseline` call a judge model. The page states, "There are no custom-code graders."
- **Gate:** a case passes at `--threshold`, 1.0 by default. The difference from the baseline never changes the exit code.
- **Publishing:** with a claude.ai sign-in, the HTML report can publish as a private artifact unless `--no-publish` is set. The JSON result holds grader explanations and evidence.
- The base is itself a plugin, with a manifest in `.claude-plugin/plugin.json` and its Skills in `skills/`. It has no `evals/` directory.

### Inferences

- It fits questions about one Skill: whether the Skill loads for a realistic request, and whether it improves the result.
- It fits a Role contract poorly. A Role contract is a prompt with placeholders, not a plugin component, so each case would hold a rendered copy that can drift. The run also ignores the target repository's `CLAUDE.md` and uses its own tool grants instead of the role's permissions (`shared/permissions.ts:45-55`).
- To compare an old Skill with a new one, run the suite once for each checkout and compare the two JSON results. The built-in difference compares with no plugin.
- The factory's own checks, such as `validateSpecs`, can't be graders inside the command. A separate step could run them on what `--keep-temp` leaves.
- Third-party Skills, such as `mattpocock-skills:tdd`, live in another plugin. A case's `plugins` field takes a list of directories, so a job could point it at the folders that `grantSkills` writes.
- The devcontainer image doesn't install `bubblewrap` or `socat` (`.devcontainer/devcontainer.json`), and neither is on the path in the environment used for this research. Implementer cases that need Bash can't run there as it stands.

## Agent SDK

### Confirmed

- The SDK is a library that runs the Claude Code binary ([Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview.md)). Each `query()` call starts a `claude` subprocess ([Hosting the Agent SDK](https://code.claude.com/docs/en/agent-sdk/hosting.md)).
- **Credential:** the overview directs readers to an API key and says that third-party developers can't offer claude.ai sign-in for their products without approval. The support article in [Credentials and usage limits](#credentials-and-usage-limits) says that a person signed in with a plan draws from that plan's limits.
- **Isolation:** `settingSources: []` skips user, project, and local settings. Managed policy, `~/.claude.json`, and auto memory still load, and the documentation warns against relying on the default options for isolation between tenants ([Use Claude Code features in the SDK](https://code.claude.com/docs/en/agent-sdk/claude-code-features.md#what-settingsources-does-not-control)).
- **Grading:** `outputFormat` returns validated structured output, and `maxBudgetUsd` caps the estimate ([TypeScript reference](https://code.claude.com/docs/en/agent-sdk/typescript.md#options)). The overview lists no eval feature.
- **Skills:** the `plugins` option loads plugins from local paths ([Plugins in the SDK](https://code.claude.com/docs/en/agent-sdk/plugins.md)).
- The SDK isn't a dependency of the base (`package.json`).

### Inferences

- Its gain over `claude -p` is typed messages and in-process hooks. Sandcastle already returns validated objects, commits, and session files, so the gain for evals is small.
- An eval on the SDK tests a different runner from the one that production uses, unless the factory moves to the SDK too.
- The SDK bundles its own Claude Code binary, so its version would need to match the pinned CLI.

## Fit with the rules

### R-FACTORY-003: a model runs only in an Agent step

Confirmed:

- The step must run a factory job whose manifest credential is `agent`, and no other step holds `CLAUDE_CODE_OAUTH_TOKEN` (`docs/adrs/0003-workflow-straitjacket.md`).
- The one-line check accepts `npm run <script>`, but the credential check looks for a `run.ts` job (`shared/workflow-rules.ts:406` and `shared/workflow-rules.ts:486-494`). A step that runs `claude plugin eval` directly fails the first check, and an `npm run` step that holds the token fails the second.
- An agent job can't hold another secret, read a GitHub token, or have write permissions (`shared/workflow-rules.ts:56-87`).
- The credential checks look for `CLAUDE_CODE_OAUTH_TOKEN` by name. They don't look for `ANTHROPIC_API_KEY` as a model credential.
- The rule applies to workflow files. A run on a person's machine is outside its `applies_to` list.

Inferences:

- An eval job splits into three: a deterministic job that prepares cases, an agent job that runs them, and a deterministic job that grades and reports. A model judge must run in an Agent step too.
- If evals use an API key, the rule's text and the checks both need a decision, because a step with only that key passes today's credential checks.

### R-FACTORY-006: roles share pinned Skills

Confirmed:

- A run gets only the Skills that its Role contract names, copied at their pinned version and loaded with `--plugin-dir`. Every other Skill is hidden (`docs/adrs/0006-shared-pinned-skills.md`). `grantSkills` does both (`shared/skills.ts:116-154`).
- A run's transcript and agent log are never published, and a summary never copies a tool's input or output (`docs/adrs/0006-shared-pinned-skills.md`).

Inferences:

- `claude -p` through `realHost` keeps the rule with no new work.
- `claude plugin eval .` loads every Skill in the base's plugin, not only the ones that one role names. That suits a Skill test, not a role test.
- The JSON result and HTML report of `claude plugin eval` can quote what the agent wrote. Uploading them as workflow artifacts of this public repository conflicts with the ban on publishing transcripts. A job could upload scores only and pass `--no-publish`.

### Other rules that shape a suite

- Code outside `.factory/`, `.github/`, and `docs/` can't name the owner or an adopting repository (R-FACTORY-001). `test/repo-agnostic.test.ts:22-42` skips Markdown, but it scans JSON, YAML, and patch files. Real issue text and diffs from this repository name the owner, so the place where cases live matters.
- An eval score from a model judge, or from cases that an agent wrote, doesn't meet the Evidence test in R-FACTORY-008, because no agent may write an Evidence source's inputs. This is an inference.

## Eval material that the repository has

The counts come from `gh issue list`, `gh pr list`, and the GitHub artifacts API on 2026-12-24.

### Issues and pull requests

- 90 issues are closed. Of these, 40 have an acceptance criteria heading, and 35 of the 40 were closed by a merged pull request.
- 27 merged pull requests come from the factory's bot, and each one closes an issue with acceptance criteria. One example is [issue #209](https://github.com/NerdIT-Tech/software-factory/issues/209) with [pull request #244](https://github.com/NerdIT-Tech/software-factory/pull/244).
- 36 closed issues keep an "Original note" section, which is the Candidate before the specifier ran. `originalNoteOf` reads it (`spec/spec-output.ts:143-151`). GitHub also returned the edit history of [issue #210](https://github.com/NerdIT-Tech/software-factory/issues/210), the one issue checked.
- 62 pull requests have a review from the factory's workflow account. Six of the 27 merged bot pull requests also have a review from a person.

These records support a case for each role:

| Role | Input | Known result |
| :- | :- | :- |
| Specifier | The original note, at the commit where the specifier ran | The Spec that a person queued |
| Implementer | The Spec, at the pull request's base commit | The merged diff and its tests |
| Reviewer | The diff, the Spec, and the check results | The posted findings and the final Door |
| Addresser | The findings and the branch | The commits that followed |

Inferences about their limits:

- The merged diff is one good answer, not the only one. Hidden tests or acceptance criteria grade better than a diff comparison.
- The repository is public, and a full checkout holds later commits. A case needs a checkout that stops at the base commit, or the agent can read the answer.
- Most reviews come from the factory's own reviewer, so its findings aren't independent ground truth. A seeded defect with a known location is a stronger reviewer case.
- An old case tests today's prompt against old code. The repository's standards at that commit apply too.

### Fixtures and the fake host

- `FakeHost` keeps issues, pull requests, branches, and dispatches in memory, and it runs scripted replies instead of a model (`test/fake-host.ts:1-6`, `test/fake-host.ts:508-515`).
- `test/harness.ts` runs each flow's jobs in workflow order. `testing.ts` exports `FakeHost` and the four `run*` functions to adopting repositories.
- `test/fixture-config.ts` describes an imaginary repository, so cases built on it name no real one.
- The scripted replies test the deterministic code around the model. They say nothing about prompt quality.
- `realHost().agent` never calls `gh` (`shared/real-host.test.ts:1168`). A host that takes its `issues` and `prs` from `FakeHost` and its `agent` from `realHost` could run a real role with no GitHub writes. This is an inference.
- That mix is direct for the specifier and the reviewer, which return text or an object. The implementer and the addresser commit to a real git repository, while `FakeHost` keeps branches in memory, so they need a bridge. The harness also uses fixed run directories, such as `/run/spec` (`test/harness.ts:48`). This is an inference.

### Deterministic checks that can grade

- **Specifier:** `parseOutput` and `validateSpecs` (`spec/steps.ts:147-153`).
- **Implementer:** `judge` (`implement/outcome.ts`), `guardChanges` (`implement/guard.ts`), the repository's `prScope`, and its `verifyCommands`.
- **Reviewer:** `ReviewSchema` (`pr-review/review-output.ts`) and `classifyDoor` (`pr-review/door.ts`).
- **Addresser:** `judgeAddress` (`address-review/verdict.ts:19-39`).
- **Every role:** the Skills in `requires:` compared with the invoked Skills in the run summary, as `skippedSkillsNote` does (`implement/jobs.ts:164-174`).

Anthropic's guidance ranks code-based grading as the fastest and most reliable, and says to test a model judge for reliability before you scale it ([Define success criteria and build evaluations](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests)).

### Run summaries and artifacts

- 177 run summaries exist: 80 from the reviewer, 51 from the specifier, 31 from the implementer, and 15 from the addresser.
- A summary holds the granted and invoked Skills, tool counts, turns, tokens, the signal, and whether the run finished (`shared/run-summary.ts:12-30`). It gives a baseline for cost and Skill use, not for quality.
- It doesn't record the model, the effort level, the prompt version, or the base commit, so it can't tie a change in the numbers to a change in a prompt.
- The `review-input` artifact, which exists for 175 runs, holds `pr.json` and `diff.patch`. These are close to the reviewer's real inputs.
- The newest artifacts expire 90 days after their run. A case that depends on one needs a copy.

## Options

These options can be combined. None is a recommendation.

1. **Role evals on the production runner.** Write a TypeScript suite that calls the role functions, such as `specAgent`, with a real agent and a fake GitHub. It has the highest fidelity and the most code to write.
2. **Skill evals with `claude plugin eval`.** Add `evals/` for the Skills that the base owns. It needs the least code, and it leaves Role contracts untested.
3. **Both.** Use option 2 for Skills and option 1 for Role contracts. It covers the published surface and leaves two case formats to maintain.
4. **Role evals on the Agent SDK.** It gives typed control, and it adds a dependency and a second runner.
5. **Deterministic scoring of past runs only.** Apply the existing checks to stored artifacts. It costs no usage, and it can't test a prompt before the prompt merges.

Each option also needs an answer to these questions:

- Which credential pays, and whether evals may use the factory's subscription limits.
- Whether evals run on a person's machine, on demand in CI, or on each change to `prompts/` or `skills/`.
- How many runs each case gets, and what score blocks a change.
- Where cases live, given R-FACTORY-001 and the package that adopting repositories install.

Claude Code also has `/eval-builder`, which builds cases from past pull requests. It tests the built-in `/code-review` command, not the factory's reviewer, and it needs a subscription and Claude Code 2.1.346 or later ([Test and tune code review](https://code.claude.com/docs/en/eval-builder.md)).

## Unconfirmed

- Whether `claude plugin eval` accepts `CLAUDE_CODE_OAUTH_TOKEN` in CI. The documentation says that it uses normal authentication and passes provider credentials to each run, but it doesn't name this variable.
- How much of a session or weekly limit one role run uses. Anthropic's pages that this research read give no token figure for the limits.
- Whether `claude plugin eval` hides the Skills that ship with Claude Code. The page lists personal and project configuration as absent, and doesn't mention bundled Skills.
- Whether a plugin eval can set the effort level. The command has no effort flag. The page says that most `CLAUDE_CODE_*` variables reach the run, so `CLAUDE_CODE_EFFORT_LEVEL` might work.
- Whether the Bash sandbox works on the `ubuntu-latest` runner after `bubblewrap` and `socat` are installed.
- Whether the `plugins` field of a case accepts a directory outside the eval suite, such as a `grantSkills` run directory.
- Whether scheduled evals on a subscription token count as "ordinary, individual usage". The terms don't define it.
- How much scores vary between runs of the same case. Only paid runs can show it.
