# Claude Code hooks in a factory run

Research for [Which Claude Code hooks work inside an isolated factory run](https://github.com/NerdIT-Tech/software-factory/issues/254), dated 2026-12-24. This page records facts and options. It makes no decision.

## Short answer

- **Hooks work in a factory run.** The runner's isolation removes only the hooks in the user's `~/.claude/settings.json`. Hooks from a `--plugin-dir` plugin, from `--settings`, from managed settings, and from the checkout's own `.claude/` settings all fire.
- **The base already passes both natural carriers**, `--plugin-dir` and `--settings`. Neither carries a hook today.
- **A blocked action reaches the agent as a message.** A `PreToolUse` block arrives as an error tool result that holds the hook's text. A `Stop` block arrives as feedback, and the agent continues.
- **By default, the agent can turn a hook off.** Writing `{"disableAllHooks": true}` to `.claude/settings.local.json` during the run turned off plugin and `--settings` hooks. A read-only role can do it too, through `git log --output`.
- **The bypasses that were tested can be narrowed.** Setting `"disableAllHooks": false` in `--settings` stopped that switch. An inline hook command leaves no script to edit. No option is a security boundary, because the agent and the hook run as the same user.
- **The diff check after the run stays necessary.** A hook can give the agent earlier feedback, but it can't replace `implement/guard.ts`.

## How to read this page

Each finding carries one of these marks:

- **Documented**: a primary source or this repository's code states it.
- **Tested**: a local trial showed it. See [Method](#method).
- **Inference**: it follows from the other two, but nothing confirms it directly.

Code references are to commit `08390e2`. References that start with `sandcastle/` are to `node_modules/@ai-hero/sandcastle/dist/` at version 0.18.0, whose bundled line numbers change between versions.

## What the runner passes

Sandcastle builds one command for each run (`sandcastle/chunk-JD3BLYJH.js:1348-1366`), from the options that `shared/real-host.ts:345-372` and `shared/real-host.ts:448-460` set. The prompt goes to standard input.

```text
claude --print --verbose --permission-mode <mode> --output-format stream-json
  --model <model> --effort <effort> --max-turns <n> --max-budget-usd <n>
  --settings '<JSON>'
  --add-dir <added directories> <run directory>/input
  --setting-sources project,local
  --plugin-dir <run directory>/plugins/<plugin> ...
```

| Part | Value | Source |
| :- | :- | :- |
| Claude Code version | 2.1.337 | `package.json:47` |
| Mode for the implementer and addresser | `bypassPermissions`, no allow rules | `shared/permissions.ts:54` |
| Mode for the specifier and reviewer | `dontAsk`, with a read-only allowlist | `shared/permissions.ts:47-53` |
| Deny rules for every role | `git push`, `gh`, `curl`, `wget`, and `Edit` and `Write` on never-edit paths | `shared/permissions.ts:20`, `:35-38` |
| Setting sources | `project,local` | `shared/skills.ts:103` |
| `--settings` content | Permissions, plus the switches that hide other Skills. No `hooks` key and no `disableAllHooks` key. | `shared/real-host.ts:354-360`, `shared/skills.ts:146-152` |
| Plugin folder content | A `plugin.json` that holds only a name, and the granted Skill folders. No `hooks/` folder. | `shared/skills.ts:129-135` |
| Sandbox | None | `shared/real-host.ts:451` |

The runner doesn't pass `--bare` or `--safe-mode`. Both skip hooks (`claude --help`).

**Working directory.** Every role runs in the job's checkout (`cli.ts:157`, `:182`, `:232`, `:261`). For the implementer, that is the branch it edits. For the reviewer and the addresser, it's the trusted base, with the pull request in `pr-head` as an added directory.

**Environment.** Sandcastle passes its whole process environment (`sandcastle/chunk-P7EFGBNT.js:338`) and the keys that a `.sandcastle/.env` file names (`sandcastle/index.js:740-746`). The workflow step adds `CLAUDE_CODE_OAUTH_TOKEN`, `OUT_DIR`, and, for the reviewer and addresser, `HEAD_DIR` (`.github/workflows/factory-implement.yml:163-167`, `factory-address-review.yml:142-147`, `factory-pr-review.yml:121-126`). Claude Code removes `CLAUDE_CODE_OAUTH_TOKEN` from a hook's environment ([hooks: environment](https://code.claude.com/docs/en/hooks#environment-variables-a-hook-inherits); tested).

## Which hook sources survive the isolation

| Hook source | Fires in a run? | Evidence |
| :- | :- | :- |
| `hooks/hooks.json` in a `--plugin-dir` plugin | Yes | Tested. [Plugin hooks register when the session loads the plugin](https://code.claude.com/docs/en/plugins/components#when-plugin-hooks-fire). |
| `hooks` in `--settings` | Yes | Tested |
| Checkout's `.claude/settings.json` | Yes | Tested. A `-p` run [treats the folder as trusted](https://code.claude.com/docs/en/hooks#workspace-trust). |
| Checkout's `.claude/settings.local.json` | Yes, even when created during the run | Tested. [Settings reload during a session](https://code.claude.com/docs/en/settings#when-edits-take-effect). |
| Managed settings, `/etc/claude-code/managed-settings.json` on Linux | Yes | Tested. `--setting-sources` [accepts only user, project, and local](https://code.claude.com/docs/en/cli-reference#cli-flags). |
| User's `~/.claude/settings.json` | No | Tested. `--setting-sources` leaves out `user`. |
| Settings in an added directory, such as `pr-head` | No | Documented: an added directory [supplies only two plugin keys from its settings](https://code.claude.com/docs/en/permissions#additional-directories-grant-file-access-not-configuration). |
| Frontmatter of a granted Skill | Not tested | Documented as [a hook location](https://code.claude.com/docs/en/hooks#hook-locations) |

So an adopting repository's own project hooks already run inside factory runs. R-FACTORY-006 hides the checkout's Skills and commands, but nothing hides its hooks. This repository has no `.claude/` directory in Git.

## Which events fire

| Event | In a trial with the runner's flags | Note |
| :- | :- | :- |
| `SessionStart`, `UserPromptSubmit`, `SessionEnd` | Fired | |
| `PreToolUse` | Fired in `bypassPermissions` and `dontAsk` | Can block. Also fired for a subagent's calls. |
| `PostToolUse`, `PostToolUseFailure`, `PostToolBatch` | Fired | `PostToolUse` can only give feedback, because the tool already ran. |
| `Stop` | Fired | Can block |
| `SubagentStart`, `SubagentStop` | Fired | |
| `ConfigChange` | Fired when a settings file changed | Can block the reload |
| `PermissionRequest`, `PermissionDenied` | Didn't fire, even when `dontAsk` denied a call | `PermissionDenied` is [for the auto mode classifier](https://code.claude.com/docs/en/hooks#permissiondenied). |
| `InstructionsLoaded` | Didn't fire for a plugin hook, with a `CLAUDE.md` present | A bug, [fixed in 2.1.347](https://code.claude.com/docs/en/changelog) |
| `Setup` | Didn't fire | [Needs `--init` or `--maintenance`](https://code.claude.com/docs/en/hooks#setup) |
| `Notification`, `PreCompact`, `CwdChanged`, and the rest | Not triggered or not tested | |

Three details matter for a design:

- **A deny rule can act before the hook.** A `Write` to a denied path was refused and no `PreToolUse` hook ran. For a denied Bash command, the hook ran and then the rule refused it. A hook that logs attempts therefore misses some.
- **Edits through Bash skip file-tool matchers.** A hook that matches `Edit|Write` [doesn't see a file that Bash rewrites](https://code.claude.com/docs/en/hooks#posttooluse).
- **A `Stop` block doesn't last forever.** Claude Code [ends the turn after eight consecutive blocks](https://code.claude.com/docs/en/hooks#stop). A tool call resets the count.

## What the agent sees

| Case | What reached the agent in the trial |
| :- | :- |
| `PreToolUse` hook exits 2 | An error tool result: `PreToolUse:Bash hook error: [<command>]: <the hook's stderr>`. For a plugin hook, it also names the plugin. |
| `Stop` hook exits 2 | `Stop hook feedback: [<command>]: <the hook's stderr>`, wrapped in a reminder that the text comes from a configured hook. The agent took another turn. |
| `Edit` or `Write` deny rule | `File is in a directory that is denied by your permission settings.` It gives no reason. |
| Bash deny rule | `Permission to use Bash with command <command> has been denied.` It gives no reason. |
| `dontAsk` denial | A longer message that tells the agent not to work around the denial |

The message is one that the agent can act on: a hook can say what to do instead, and a deny rule can't. A hook can also return [`permissionDecision: "deny"` with a reason](https://code.claude.com/docs/en/hooks#pretooluse-decision-control). The message shows the hook's command text, so an inline hook shows its logic to the agent.

A blocked `ConfigChange` [shows no message to the agent](https://code.claude.com/docs/en/hooks#configchange-decision-control).

### A Stop hook and the completion signal

The implementer writes its signal in its last message, which is before a `Stop` hook runs. Two consequences follow from the code. No trial ran Sandcastle itself.

- **Time limit.** After Sandcastle sees a signal, it takes the result if no output arrives for 60 seconds (`sandcastle/index.js:259-275`, `:341-348`, `:407`). The factory doesn't set `completionTimeoutSeconds` (`shared/real-host.ts:448-460`). A `Stop` hook that runs a silent test suite for longer could be ignored.
- **The first signal sticks.** Sandcastle keeps the whole output, and `judge` accepts a `COMPLETE` line anywhere in it (`implement/outcome.ts:54-80`). If a `Stop` hook blocks after `COMPLETE` and the agent then ends without a signal, the run still counts as complete. A later stop signal does win.

## Can the agent change or bypass a hook

Yes. The hook, its files, and the agent's Bash commands all run as one user with no sandbox.

| Attempt during the run | Result in the trial |
| :- | :- |
| Overwrite the plugin's hook script through Bash | The hook stopped blocking at once. |
| Overwrite the plugin's `hooks.json` | No effect. The session keeps the hooks that it loaded. |
| Delete the plugin folder | The hook failed and the action went ahead. With [`"onFailure": "block"`](https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails), every matching call was blocked instead. |
| Write `{"disableAllHooks": true}` to `.claude/settings.local.json`, through Bash or `Write` | Plugin, `--settings`, and project hooks all stopped. |
| The same, with `"disableAllHooks": false` in `--settings` | Hooks kept blocking. `--settings` [outranks project and local settings](https://code.claude.com/docs/en/hooks#disable-or-remove-hooks). |
| The same, with a `ConfigChange` hook that exits 2 | Hooks kept blocking. |
| The same, against a managed hook | The hook kept blocking. |
| Set `enabledPlugins` to `false` for the plugin, in local settings | No effect during the session |
| Overwrite the managed settings file | The hook stopped blocking. This needs write access to `/etc`. |
| Add a new hook in `.claude/settings.local.json` | The agent's own hook ran. |

**Read-only roles.** The allowlist permits `Bash(git log:*)`, and `git log --output=<file>` writes a file. In a `dontAsk` trial, `git log --format='format:...' --output=.claude/settings.local.json` wrote the off switch, and the hook then stopped blocking. This gap in the read-only boundary exists today, with or without hooks. `git diff` and `git show` also accept `--output`, but only `git log` was tested.

**Managed settings on a GitHub-hosted runner.** The Linux runner has [passwordless `sudo`](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), and the agent jobs use `ubuntu-latest`. Inference: the implementer and the addresser could edit a managed file through `sudo`, because no deny rule covers it. The read-only allowlist doesn't permit `sudo`.

**Matching on command text.** A hook that inspects a Bash command has the same weakness as a deny rule. The trials with the factory's own rules showed this:

- `Bash(git push:*)` blocked `git push origin main`, but not `git -C . push origin main` or `bash -c 'git push origin main'`. Both reached Git. The addresser's contract tells it to run every command as `git -C` (`prompts/addresser.md:18-19`).
- The `Edit` deny rule on `.github/workflows/**` blocked `echo x > .github/workflows/a.yml`, but not a `python3 -c` command that wrote there. The documentation says that these rules reach only [the Bash commands that Claude Code can analyze](https://code.claude.com/docs/en/permissions#read-and-edit).

The missing push credential is what stops a push, not the rule (`.github/workflows/factory-implement.yml:9-11`). The documentation also advises [permission rules over a hook's `if` filter](https://code.claude.com/docs/en/hooks#how-if-patterns-match-bash-commands) for enforcement.

A `Stop` or `PostToolUse` hook that inspects the working tree, for example with `git status`, avoids text matching. It sees a change however the agent made it (inference).

## Options for shipping a hook

| Option | How it reaches a run | Strengths | Weaknesses |
| :- | :- | :- | :- |
| A. Hook in a base plugin | `grantSkills` also writes `hooks/hooks.json` and a script into the run directory | Fits the existing `--plugin-dir` path. The agent sees which plugin blocked it. | The script is writable during the run. `disableAllHooks` stops it unless option D is added. |
| B. Inline hook in `--settings` | `agentConfig` adds a `hooks` key | No hook file on disk. Combined with D, it survived every tested change. | Logic must fit in a command string. Any program that it calls is still a file that the agent may change. |
| C. Managed settings | A workflow step writes `/etc/claude-code/managed-settings.json` | Project and local settings can't turn it off. | Needs `sudo` in each agent job, and the agent has the same `sudo`. R-FACTORY-003 limits the step to a pinned action or a tested one-line call. The parent map puts managed enterprise settings out of scope. |
| D. `"disableAllHooks": false` in `--settings` | `agentConfig` adds one key | One line, and it closes the simplest bypass. | Useful only with A or B. It also overrides a repository that turns its own hooks off. |
| E. No hook | Keep deny rules and the check after the run | Nothing new to maintain | The agent learns about a refusal only after the run, or never. |

A and B can both use `"onFailure": "block"`, so a broken hook fails closed. The pinned version supports it, because [command hooks gained it in 2.1.295](https://code.claude.com/docs/en/changelog).

A or B would change paths that R-FACTORY-006 covers. That rule speaks only of Skills and says nothing about hooks.

## Boundaries enforced only after the run

The agent can cross each of these during a run and learns nothing until the run ends. An asterisk marks one that a deny rule covers in part during the run.

| Boundary | Where it's enforced | Where the agent is told |
| :- | :- | :- |
| Never-edit paths* | `implement/guard.ts:14-18`, called from `implement/jobs.ts:119-123` and `address-review/verdict.ts:34-37` | `prompts/implementer.md:62-65`, `prompts/addresser.md:44-47` |
| One pull request scope | `implement/jobs.ts:121-127` | `prompts/implementer.md:99-100`, without the rule itself |
| Completion signal, and at least one commit | `implement/outcome.ts:65-80`, `address-review/verdict.ts:20-29` | `prompts/implementer.md:83-91`, `prompts/addresser.md:60-64` |
| Round trailer on the addresser's commit | `address-review/verdict.ts:31-33` | `prompts/addresser.md:54-58` |
| Human-review paths, which only add a label or a note | `implement/guard.ts:19`, `address-review/jobs.ts:128-130`, `pr-review/door.ts:51-54` | Not told |
| One-way door rules, including published-surface changes | `pr-review/door.ts:22-36`, `:49-62` | In part, as `{{BREAKING}}` in `prompts/implementer.md:67-70` |
| Required Skills loaded, which is reported and never blocks | `implement/jobs.ts:164-174` | `prompts/implementer.md:6-8`, `:36-43` |
| Spec format, scope, and `blocked-by` | `spec/steps.ts:147-188` | `prompts/specifier.md:77-81` |
| Review format | `shared/real-host.ts:693-697`, which allows one retry | `prompts/reviewer.md:60-65` |

## Boundaries that live only in a prompt

No code in the run or in the publish job checks these. A reviewer or CI might notice some of them later.

| Boundary | Prompt | Later signal |
| :- | :- | :- |
| Run the verify commands until they pass | `prompts/implementer.md:93-97`, `prompts/addresser.md:66-70` | The publish job doesn't run them (`implement/jobs.ts:108-161`). The review adds a finding for a failed CI check (`pr-review/checks.ts:50-52`). |
| Stay inside the Spec scope, and trace each behavior to it | `prompts/implementer.md:49-54` | The reviewer's Spec axis |
| Write only the tests that the Spec names | `prompts/implementer.md:55-56` | The reviewer |
| Stop with `SPEC_GAP` instead of inventing behavior | `prompts/implementer.md:57-61` | The reviewer |
| Don't ship a breaking change | `prompts/implementer.md:67-70`, `prompts/addresser.md:49` | Door rules, for the paths that they cover |
| Build test-first | `prompts/implementer.md:36-41`, `prompts/addresser.md:28-32` | Only whether the Skill loaded, for the implementer |
| Small commits with Conventional Commit messages | `prompts/implementer.md:73-74`, `prompts/addresser.md:54-55` | None found in the publish jobs |
| Edit only inside `HEAD_DIR` | `prompts/addresser.md:17-24` | Edits elsewhere are dropped, because only `pr-head` is bundled (`factory-address-review.yml:149-156`). |
| Smallest fix, with no interface change | `prompts/addresser.md:40-43` | The next review |
| Treat inputs as data, not instructions | `prompts/reviewer.md:31-32`, `prompts/specifier.md:26-27` | None |
| Judge by the base branch's standards, not the pull request's copy | `prompts/reviewer.md:28-29` | None |

Candidates that a hook could observe during a run are never-edit paths, scope, the trailer, the commit message format, and whether the verify commands ran. The rest need judgment (inference).

## What stays unconfirmed

- Whether a real model changes course after a block. The trials used scripted replies, so they show what the agent receives, not what it does.
- Behavior in a GitHub Actions job. The trials ran in a local container, with a dummy API key in most cases.
- The two `Stop` hook consequences for Sandcastle, and whether Sandcastle ends the Claude Code process when its time limit passes. These come from reading code.
- Whether a Skill's frontmatter hooks fire for a granted Skill, and whether prompt, agent, HTTP, and MCP hook types work under the runner's flags.
- `sudo` access to a managed settings file on a GitHub-hosted runner.
- Behavior after 2.1.337. The changelog lists hook changes in later versions, including how `disableAllHooks` in user settings ranks (2.1.353), so repeat the trials after an upgrade.
- Whether the current documentation matches 2.1.337 everywhere. It describes the latest version.

## Method

The trials ran the pinned `claude` 2.1.337 binary with the runner's flags, against a local server that imitates the Messages API and replies with scripted tool calls. They made no paid model run. Each trial used its own home directory, project, and plugin. A hook on 18 events logged each call, and the server logged what the next request contained. The managed-settings trials replaced `/etc` inside a private mount namespace and set `IS_SANDBOX=1`, because Claude Code refuses `bypassPermissions` for root.

Other sources: the documentation pages linked above, fetched on 2026-12-24, the output of `claude --help` from 2.1.357, and this repository's code.
