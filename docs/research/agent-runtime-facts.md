# What an agent runtime must provide to run on a subscription account

Research for [issue 424](https://github.com/NerdIT-Tech/software-factory/issues/424), which belongs to [the planning map](https://github.com/NerdIT-Tech/software-factory/issues/421). It covers what the factory relies on from Claude Code on January 1, 2027, and how OpenAI's Codex CLI compares. It reports facts, and it leaves the design decisions to other tickets.

The **agent runtime** is the command-line program that runs a model in an Agent step. Today it is Claude Code, which the factory starts through the package `@ai-hero/sandcastle` (the **runner**).

## How to read the sources

- **Documented:** the claim comes from official documentation, which describes the latest version and not only the pinned one.
- **Source:** the claim comes from the code of the pinned packages, `@anthropic-ai/claude-code` 2.1.337 and `@ai-hero/sandcastle` 0.18.0, or from Codex source at commit `cfbdbdc`. Claude Code ships as a compiled program, so a claim about it means that its text contains the named field or message.
- **Simulated:** a stand-in `claude` script printed fixed output to the real runner code. It shows what the runner and the factory do with that output, not what Claude Code prints.
- **Inference:** a conclusion from those facts.

No model ran for this research, and no credential was read.

## Summary

- **Subscription:** `claude setup-token` makes a one-year token for `CLAUDE_CODE_OAUTH_TOKEN`, and `claude -p` with it draws from the plan's limits. Four kinds of credential outrank it. The token alone doesn't rule out per-token spend: an API key in the environment, an `apiKeyHelper` in the checkout's settings, or usage credits on the account can each cause it.
- **Usage limits:** Claude Code has a structured event, `rate_limit_event`, with a status and a reset time in epoch seconds. The runner drops it, so the factory reads prose. The pinned version's prose gives a time such as `resets 3:45pm`, which the factory doesn't parse. If the run also writes to stderr, the factory misses the limit message.
- **Permissions:** `dontAsk` with an allowlist gives a read-only run, and deny rules hold in every mode. Bash rules match command text and aren't a security boundary, so the factory's later check of the changed paths is still needed.
- **Skills, model, and effort:** each has a flag for one run. Hiding every other Skill takes several settings that are specific to Claude Code.
- **Output:** Claude Code can check output against a JSON Schema with `--json-schema`. The factory doesn't use it. The runner finds a tag in the text and checks its content with Zod.
- **Comparison:** Codex CLI supports unattended runs on a ChatGPT plan. On personal plans, it needs a login file that changes and must be saved between runs, and OpenAI says not to use that method for public repositories. Its `exec` output has no structured limit or reset time, it has no stable turn or spend cap, and this research found no flag that loads Skills from a folder.

## What a runtime must provide

This table lists what the factory uses today. The last column is the Codex equivalent.

| Need | Claude Code today | Codex CLI |
| --- | --- | --- |
| Unattended sign-in on a subscription | `CLAUDE_CODE_OAUTH_TOKEN`, a fixed value for one year | `CODEX_ACCESS_TOKEN` on Business and Enterprise workspaces, or a saved `auth.json` that Codex refreshes |
| A way to tell which credential is in use | `apiKeySource` in the first event | `codex login status` |
| Structured usage limit and reset time | `rate_limit_event`, which the runner drops | Only in `codex app-server`, not in `codex exec` |
| Read-only run | `dontAsk`, an allowlist, and deny rules | `--sandbox read-only`, enforced by the operating system |
| Protected paths in an edit run | `Edit(<path>)` deny rules | Fixed protected directories, and per-path access in a permissions profile |
| Skills for one run | `--plugin-dir` | No equivalent flag found |
| Hide every other Skill | Settings passed with `--settings` | `skills.config` and `skills.bundled.enabled` |
| Model and effort for one run | `--model`, `--effort` | `--model`, `-c model_reasoning_effort=...` |
| Turn and spend caps | `--max-turns`, `--max-budget-usd` | A token limit, `features.rollout_budget`, that is under development |
| Output that a schema checks | `--json-schema`, unused today | `--output-schema` |
| A session to resume after bad output | `--resume` | `codex exec resume` |
| A transcript for the run summary | `~/.claude/projects/<folder>/<id>.jsonl` | `~/.codex/sessions/`, in another format |

The factory's side of this table is in [`real-host.ts`](https://github.com/NerdIT-Tech/software-factory/blob/f16e04a90b03b560b6f713c65c17778685daa810/shared/real-host.ts), [`permissions.ts`](https://github.com/NerdIT-Tech/software-factory/blob/f16e04a90b03b560b6f713c65c17778685daa810/shared/permissions.ts), [`skills.ts`](https://github.com/NerdIT-Tech/software-factory/blob/f16e04a90b03b560b6f713c65c17778685daa810/shared/skills.ts), and [`role.ts`](https://github.com/NerdIT-Tech/software-factory/blob/f16e04a90b03b560b6f713c65c17778685daa810/shared/role.ts). The Codex sources are in [the comparison](#comparison-with-codex-cli).

## Subscription

### Facts

- `claude setup-token` creates a one-year OAuth token for CI and scripts. It needs a Pro, Max, Ultra, Team, or Enterprise plan. Documented: [Generate a long-lived token](https://code.claude.com/docs/en/authentication#generate-a-long-lived-token)
- "When you're signed in with your Claude plan, the Claude Agent SDK and `claude -p` still draw from your subscription limits." Anthropic announced a change to this and paused it on June 15, 2026. Documented: [Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)
- When several credentials are present, Claude Code takes the first in this order. Documented: [Authentication precedence](https://code.claude.com/docs/en/authentication#authentication-precedence)

  1. Cloud provider credentials, when a variable such as `CLAUDE_CODE_USE_BEDROCK` is set
  2. `ANTHROPIC_AUTH_TOKEN`
  3. `ANTHROPIC_API_KEY`, which `-p` always uses when it is present
  4. The output of `apiKeyHelper`
  5. `CLAUDE_CODE_OAUTH_TOKEN`
  6. Anthropic profiles and federation credentials
  7. A saved `/login`

  An organization's gateway sign-in can replace this order.
- Bare mode (`--bare`) never reads `CLAUDE_CODE_OAUTH_TOKEN`. The docs say that it "will become the default for `-p` in a future release". Documented: [Bare mode](https://code.claude.com/docs/en/headless#start-faster-with-bare-mode)
- The first event of a run, `system/init`, has `apiKeySource`. It is `none` when the session uses no API key, which covers a subscription but also a bearer token or a cloud provider. Documented: [`ApiKeySource`](https://code.claude.com/docs/en/agent-sdk/typescript#apikeysource)
- Advertised plan limits "assume ordinary, individual usage". OAuth sign-in is for the plan's purchaser, and a developer may not route requests through plan credentials on behalf of their users. Documented: [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use)
- For a secret that several repositories share, the docs recommend an API key instead, because the OAuth token is tied to the person who made it. Documented: [GitHub Actions](https://code.claude.com/docs/en/github-actions)

### What could cause per-token spend

- **A credential that outranks the token.** Any of the first four in the list. An `ANTHROPIC_API_KEY` in the environment results "in API usage charges rather than using your subscription's included usage". Documented: [Use Claude Code with your plan](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan)
- **The checkout's Claude Code settings.** In a `-p` run, Claude Code uses the `env` block and `apiKeyHelper` from a repository's settings file, even in a folder that nobody trusted. Documented: [What runs before you trust a folder](https://code.claude.com/docs/en/permissions#what-runs-before-you-trust-a-folder) The factory passes `--setting-sources project,local`, so a run reads that file. Source: [`RUN_SETTING_SOURCES`](https://github.com/NerdIT-Tech/software-factory/blob/f16e04a90b03b560b6f713c65c17778685daa810/shared/skills.ts)
- **The checkout's `.sandcastle/.env` file.** The runner adds its values to the agent's environment, over those of the job. Source: [`resolveEnv`](https://unpkg.com/@ai-hero/sandcastle@0.18.0/dist/index.js#L740), [`no-sandbox`](https://unpkg.com/@ai-hero/sandcastle@0.18.0/dist/chunk-P7EFGBNT.js#L338) The simulation confirmed that a variable from this file reaches the `claude` process.
- **Usage credits.** When they're on, requests past a plan limit "switch to pay-as-you-go pricing" at standard API rates, until the monthly spend limit or the balance stops them. This is an account setting. Documented: [Manage usage credits](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans)
- **A model or mode that bills to usage credits.** Fast mode always does on a subscription. Some Fable use and some 1M-context use does, depending on the plan. In `-p`, a Fable request that bills to credits does so "without asking". Documented: [Fast mode](https://code.claude.com/docs/en/fast-mode), [Fable and usage credits](https://code.claude.com/docs/en/model-config#fable-and-usage-credits) The factory's roles use `claude-sonnet-5-5`, and nothing in the factory turns on fast mode.

`--max-budget-usd` doesn't prevent any of this. It compares a local cost estimate with the cap, and the estimate isn't a bill. Documented: [CLI flags](https://code.claude.com/docs/en/cli-reference#cli-flags)

### What the facts rule out

- Holding only `CLAUDE_CODE_OAUTH_TOKEN` in the Agent step doesn't prove that the run has no per-token spend. Usage credits must also be off, and no file in the checkout may supply another credential.
- `apiKeySource` can show that a run used an API key. It can't show that requests were billed to usage credits.

## Usage limits

### Facts

- Claude Code defines a `rate_limit_event` message. Its `rate_limit_info` has `status` (`allowed`, `allowed_warning`, or `rejected`) and an optional `resetsAt`. Documented: [`SDKRateLimitEvent`](https://code.claude.com/docs/en/agent-sdk/typescript#sdkratelimitevent)
- In version 2.1.337, the event's schema also has `rateLimitType` (such as `five_hour` or `seven_day`), `overageStatus`, `overageResetsAt`, and `isUsingOverage`. Its field text calls a window's reset time "unix epoch seconds". These fields aren't in the public documentation, and some are marked internal. Source: the Claude Code 2.1.337 program
- Other structured signals say that a limit stopped the run, but not when it resets:
  - An assistant message can carry `error: "rate_limit"`. Documented: [`SDKAssistantMessage`](https://code.claude.com/docs/en/agent-sdk/typescript#sdkassistantmessage)
  - The result has `is_error` and an optional `api_error_status`. Documented: [`SDKResultMessage`](https://code.claude.com/docs/en/agent-sdk/typescript#sdkresultmessage)
- The `system/api_retry` event can hold `usage_limit.resets_at`, but only with `CLAUDE_CODE_RETRY_WATCHDOG` set and in version 2.1.348 or later. The pinned version is older. Documented: [Handle API retries](https://code.claude.com/docs/en/headless#handle-api-retries)
- The limit message in prose is `You've hit your session limit · resets 3:45pm`, or `resets Mon 12:00am` for a weekly limit. Documented: [You've hit your session limit](https://code.claude.com/docs/en/errors#youve-hit-your-session-limit)
- The runner reads only assistant content, the result text, and the session ID from Claude Code's stream. It ignores `rate_limit_event`. Source: [`parseStreamJsonLine`](https://unpkg.com/@ai-hero/sandcastle@0.18.0/dist/chunk-JD3BLYJH.js#L511)
- The runner can pass every raw line to a callback, `onAgentStreamEvent`, when it logs to a file. In the simulation, the callback received the `rate_limit_event` line. The factory doesn't set this callback.

### What the factory misses today

- **The reset time.** `usageLimitReset` reads only `usage limit reached|<epoch seconds>`. The pinned program contains no code that builds that form, and the documented messages don't use it. In the simulation, the documented session message counted as a limit and returned no reset time. Source: [`usage-limit.ts`](https://github.com/NerdIT-Tech/software-factory/blob/f16e04a90b03b560b6f713c65c17778685daa810/shared/usage-limit.ts) Inference: today every Parked issue restarts on each wake instead of after its reset.
- **A limit hidden by stderr.** When `claude` exits with an error, the runner reports stderr if it isn't empty, and the result text only if it is. Source: [`invokeAgent`](https://unpkg.com/@ai-hero/sandcastle@0.18.0/dist/index.js#L353) In the simulation, one line on stderr made the factory read a limit as a failure. Claude Code documents such a line: it warns on stderr when an untrusted folder's settings hold `permissions.allow` rules. Documented: [What runs before you trust a folder](https://code.claude.com/docs/en/permissions#what-runs-before-you-trust-a-folder) Inference: in a repository with those rules, a limit spends an attempt.
- **Some organization limits.** `isUsageLimit` doesn't match the documented messages `You've hit your org's monthly spend limit` and `You've hit your team's shared budget`. Simulated against [the documented messages](https://code.claude.com/docs/en/errors#youve-hit-your-monthly-spend-limit).

## Permissions

### Facts

- **Read-only run.** `dontAsk` denies every call that would otherwise prompt. Reads in the working directories and a built-in set of read-only Bash commands still run without an allow rule. Documented: [`dontAsk` mode](https://code.claude.com/docs/en/permission-modes#deny-tool-calls-that-need-approval-with-dontask-mode)
- **Edit run.** `bypassPermissions` ignores allow rules, but deny rules "block in every mode". It also allows writes to Claude Code's own protected paths, such as `.git` and `.claude`. Documented: [Available modes](https://code.claude.com/docs/en/permission-modes#available-modes), [Protected paths](https://code.claude.com/docs/en/permission-modes#protected-paths)
- **Path rules.** `Edit(<path>)` covers every built-in tool that edits files. Claude Code accepts `Write(<path>)` and never matches it. The factory writes both, so only the `Edit` half has an effect. Documented: [Rules that don't match](https://code.claude.com/docs/en/permissions#writepath-globpath-and-greppath-rules-dont-match)
- **Bash and paths.** Outside sandboxing, Claude Code also checks the target of a redirect or of `tee` against `Edit` rules. Documented: [Redirections](https://code.claude.com/docs/en/permissions#redirections)
- **Bash rules.** A deny rule "isn't a security boundary around the program". `Bash(git push *)` doesn't stop `git -C . push`, and `Bash(curl *)` doesn't stop `/usr/bin/curl`. Documented: [What a Bash rule doesn't match](https://code.claude.com/docs/en/permissions#what-a-bash-rule-doesnt-match)
- **A gap in the read-only list.** The docs list `git log --output=<file> main` as a match for a `git log` allow rule, and that option writes a file. Documented: [Wildcard patterns](https://code.claude.com/docs/en/permissions#wildcard-patterns) The factory allows `Bash(git log:*)`.
- **Hooks in the checkout.** A hook in the project's settings runs in `-p` and can approve a call that `dontAsk` would deny. It can't override a deny rule. Documented: [`dontAsk` mode](https://code.claude.com/docs/en/permission-modes#deny-tool-calls-that-need-approval-with-dontask-mode), [Precedence among rules, hooks, and mods](https://code.claude.com/docs/en/permissions#precedence-among-rules-hooks-and-mods)
- **Stronger enforcement.** Sandboxing limits files and network for shell commands at the operating-system level. The docs still say that it "isn't a security boundary". Documented: [How permissions interact with sandboxing](https://code.claude.com/docs/en/permissions#how-permissions-interact-with-sandboxing) The factory doesn't turn it on, and it uses the runner's no-sandbox provider.

### What the facts rule out

- The runtime's rules can't be the only protection for never-edit paths. An edit run can change a file through a program that the rules don't see. The factory already checks the changed paths after the run, as `permissions.ts` says.
- A read-only run depends on the runtime's own understanding of shell commands. Another runtime can't reuse the factory's rule strings, because they're Claude Code syntax in [`Permissions`](https://github.com/NerdIT-Tech/software-factory/blob/f16e04a90b03b560b6f713c65c17778685daa810/shared/permissions.ts).

## Skills, model, and effort

### Facts

- **Skills to load.** `--plugin-dir` loads a plugin folder for one session, and it repeats. Documented: [CLI flags](https://code.claude.com/docs/en/cli-reference#cli-flags)
- **Skills to hide.** It takes these settings together. All of them work through `--settings`, which is how the factory passes them. Documented: [Settings reference](https://code.claude.com/docs/en/settings-reference)
  - `disableBundledSkills` for the Skills that ship with Claude Code
  - `syncClaudeAiSkills` and `syncClaudeAiPlugins` for the account's own
  - `skillOverrides` for each Skill in the checkout
  - `enabledPlugins` for built-in plugins
  - `--setting-sources project,local`, to leave out the user's own
- **Added directories.** `--add-dir` also loads Skills, commands, and subagents from that directory's `.claude/`. The factory turns off the Skills and commands, but not the subagents. Documented: [Additional directories](https://code.claude.com/docs/en/permissions#additional-directories-grant-file-access-not-configuration) Source: [`checkoutSkillNames`](https://github.com/NerdIT-Tech/software-factory/blob/f16e04a90b03b560b6f713c65c17778685daa810/shared/skills.ts)
- **Load failures.** The `system/init` event lists loaded plugins and `plugin_errors`, so a run can prove that a Skill's plugin loaded. Documented: [Fail CI when a plugin doesn't load](https://code.claude.com/docs/en/headless#fail-ci-when-a-plugin-or-mcp-server-doesnt-load)
- **Model.** `--model` overrides the `model` setting and `ANTHROPIC_MODEL`. Documented: [CLI flags](https://code.claude.com/docs/en/cli-reference#cli-flags)
- **Effort.** `--effort` overrides settings, but the variable `CLAUDE_CODE_EFFORT_LEVEL` overrides the flag. If a model doesn't support a level, Claude Code uses the highest supported level below it. An organization's cap can also lower it. Documented: [Adjust effort level](https://code.claude.com/docs/en/model-config#adjust-effort-level)
- **What the run used.** The `system/init` event reports the model and can report the effort. Documented: [`SDKSystemMessage`](https://code.claude.com/docs/en/agent-sdk/typescript#sdksystemmessage)

### What the facts rule out

- A `--model` value isn't enough to describe a run for two runtimes. Model names and the meaning of an effort level belong to one runtime. Even within Claude Code, "the effort scale is calibrated per model".

## Output

### Facts

- `--json-schema` makes Claude Code check the output against a JSON Schema and ask the model again on a mismatch. The result goes in `structured_output`. Documented: [Structured outputs](https://code.claude.com/docs/en/agent-sdk/structured-outputs), [Get structured output](https://code.claude.com/docs/en/headless#get-structured-output)
- A run that never gives valid output can end with the subtype `error_max_structured_output_retries`. A `success` result can also lack `structured_output`, so a caller must check for the field. Documented: [Error handling](https://code.claude.com/docs/en/agent-sdk/structured-outputs#error-handling)
- `format` keywords, such as `"format": "email"`, aren't enforced. Documented: [CLI flags](https://code.claude.com/docs/en/cli-reference#cli-flags)
- The factory uses a different method. The runner takes the last `<tag>` block in the agent's text, parses it as JSON, and validates it with a Zod schema. With `maxRetries: 1`, it resumes the session once after a failure. This needs only text output and a session to resume, not schema support in the runtime. Source: [`extractStructuredOutput`](https://unpkg.com/@ai-hero/sandcastle@0.18.0/dist/index.js#L941), [`runForObject`](https://github.com/NerdIT-Tech/software-factory/blob/f16e04a90b03b560b6f713c65c17778685daa810/shared/real-host.ts)
- The runner's parser doesn't read `structured_output`. Source: [`parseStreamJsonLine`](https://unpkg.com/@ai-hero/sandcastle@0.18.0/dist/chunk-JD3BLYJH.js#L511)

### What the facts rule out

- The factory can't use `--json-schema` only by adding the flag. The runner would drop the checked value.
- Structured output isn't a requirement that separates runtimes. The tag method works with any runtime that returns its final text, and a runtime that can't resume loses only the retry.

## Comparison with Codex CLI

Codex CLI is OpenAI's command-line agent. The runner already has a provider for it. OpenAI's documentation moved from `developers.openai.com/codex` to `learn.chatgpt.com/docs`, and these links use the new address.

### Facts

- **Unattended run.** `codex exec` runs without a person, and `--json` prints one event per line. Documented: [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)
- **Subscription, personal plans.** `codex exec` can use a ChatGPT login saved in `auth.json`. Codex refreshes that file, so each run must save the new version, and only one job at a time may use a copy. OpenAI calls this advanced, recommends API keys for CI, and says: "Do not use this workflow for public or open-source repositories." Documented: [Maintain Codex account auth in CI/CD](https://learn.chatgpt.com/docs/auth/ci-cd-auth)
- **Subscription, workspaces.** A Business or Enterprise workspace can create an access token for `CODEX_ACCESS_TOKEN`, which needs no saved file. OpenAI says to use it only on trusted runners and not in public CI. Documented: [Access tokens](https://learn.chatgpt.com/docs/enterprise/access-tokens)
- **Which credential wins.** In `codex exec`, `CODEX_API_KEY` comes first, then `CODEX_ACCESS_TOKEN`, then the saved login. Source: [`load_auth`](https://github.com/openai/codex/blob/cfbdbdcc4a6308425c91e70d30fca332f1bdd530/codex-rs/login/src/auth/manager.rs#L1701)
- **Per-token spend.** An API key bills at API rates. After a plan's limits, ChatGPT credits can also extend usage. Documented: [Authentication](https://learn.chatgpt.com/docs/auth), [Pricing](https://learn.chatgpt.com/docs/pricing)
- **Usage limits.** The error event of `codex exec --json` holds only a `message` string. Source: [`ThreadErrorEvent`](https://github.com/openai/codex/blob/cfbdbdcc4a6308425c91e70d30fca332f1bdd530/codex-rs/exec/src/exec_events.rs#L94) Codex knows the reset time internally and writes it into that prose. Source: [`UsageLimitReachedError`](https://github.com/openai/codex/blob/cfbdbdcc4a6308425c91e70d30fca332f1bdd530/codex-rs/protocol/src/error.rs#L914) A different interface, `codex app-server`, gives `resetsAt` in epoch seconds and the error `usageLimitExceeded`. Documented: [App server](https://learn.chatgpt.com/docs/app-server)
- **Read-only run.** `codex exec` uses a read-only sandbox by default. Documented: [Permissions and safety](https://learn.chatgpt.com/docs/non-interactive-mode#permissions-and-safety)
- **Protected paths.** With `workspace-write`, `.git`, `.agents`, `.codex`, and `.aws` stay read-only, including everything under them. Documented: [Protected paths](https://learn.chatgpt.com/docs/agent-approvals-security#protected-paths-in-writable-roots) A permissions profile sets `read`, `write`, or `deny` for other paths. Documented: [Configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference)
- **The runner's provider.** It always passes either `--dangerously-bypass-approvals-and-sandbox` or full-access sandbox settings to Codex. Source: [`buildCodexPrintCommand`](https://unpkg.com/@ai-hero/sandcastle@0.18.0/dist/chunk-JD3BLYJH.js#L1038)
- **Skills.** Codex finds Skills in `.agents/skills` in the repository, in the user's home, and in `/etc/codex/skills`. Configuration can turn off a Skill by path or name, and turn off the bundled ones. Documented: [Build skills](https://learn.chatgpt.com/docs/build-skills)
- **Model and effort.** `--model` and the configuration key `model_reasoning_effort` set them, and `-c` sets any key for one run. Documented: [Developer commands](https://learn.chatgpt.com/docs/developer-commands?surface=cli), [Configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference)
- **Output.** `--output-schema` asks for a final response that matches a JSON Schema. Documented: [Create structured outputs](https://learn.chatgpt.com/docs/non-interactive-mode#create-structured-outputs-with-a-schema)

### What Codex lacks

- A fixed token for a personal plan. A GitHub-hosted runner would have to write the refreshed login back to a secret after each run.
- A limit status and reset time in `codex exec` output.
- A stable cap for one run. The setting `features.rollout_budget` limits tokens, but the [configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference) calls it under development, and it's off by default. No turn cap appears in the documentation or in the [`exec` options](https://github.com/openai/codex/blob/cfbdbdcc4a6308425c91e70d30fca332f1bdd530/codex-rs/exec/src/cli.rs).
- A flag that loads Skills from a folder for one run. None appears in the same sources.
- Through this runner, its own read-only sandbox, unless the runner changes.

Codex is stronger on one point: a read-only run and read-only paths are enforced below the command text.

## Conflicts with this repository's rules and the map

- **The map, "no per-token API spend".** The subscription token doesn't guarantee it. The map also says that no configuration may bypass this rule, but a merged `.claude/settings.json` or `.sandcastle/.env` can supply a credential that outranks the token. The map already treats merged configuration as trusted code. Usage credits are an account setting that no code in the factory checks.
- **R-FACTORY-003.** It names `CLAUDE_CODE_OAUTH_TOKEN` as the one model credential. A second runtime needs another name. Codex on a personal plan also needs something to save the refreshed login after the run, and the rule allows no step but the Agent step to hold the credential. The rule as written covers only Claude's token.
- **R-FACTORY-006.** It requires `--plugin-dir` and names Skills "that ship with Claude Code" and "that claude.ai syncs". Another runtime can't meet those words. It would need its own way to load only the named Skills and hide the rest.
- **The Parked entry in the glossary.** It says that the factory skips the issue "until the limit resets". Today the factory has no reset time from Claude Code's documented messages.

## Points that only a live test can confirm

1. **Whether `rate_limit_event` arrives in a factory run.** The docs describe the event for the Agent SDK, and no page shows it in `claude -p` output. Test: save the raw stream of a run with a `setup-token` token, and look for the event, `status`, and `resetsAt`.
2. **What a real limit looks like.** The exit code, the order of events, the result text, and anything on stderr. Test: save the raw stream and stderr of a run that hits the session limit.
3. **Whether the event shows usage credits.** The fields `isUsingOverage` and `overageStatus` are undocumented. Test: run past a limit with a small credit balance, and compare the event with the account's usage page. This test costs money.
4. **Whether a project `env` block can set `ANTHROPIC_API_KEY` over the token.** The docs list variables that project settings can't set. The list names the claude.ai sign-in variables and doesn't name this one, but it says "they include". Test: set an invalid key in `.claude/settings.json`, and check `apiKeySource` and the error.
5. **Whether a read-only run can write with `git log --output=<file>`.** The allow rule matches, but another check might deny it. Test: ask a `dontAsk` run to do it in an empty repository.
6. **Whether `--json-schema` works under `dontAsk`.** It adds a tool named `StructuredOutput`, and no page says whether an allowlist must name it. Test: run a small schema with the factory's read-only permissions.
7. **Whether the plugin and Skill settings hide everything.** Test: compare the `skills` and `plugins` lists in `system/init` with the Role contract.
8. **Whether a personal Codex login survives on ephemeral runners.** Test: two runs more than eight days apart, with the saved file restored each time, in a private repository.

## Sources not found

- No page states whether an unattended factory is "ordinary, individual usage". The docs offer `setup-token` for CI, and the legal page sets the general condition. Only Anthropic can answer for a specific use.
- No page lists what Claude Code prints to stderr during a run.
- The Codex absences rest on a search of the pages and the source files that this document links, not on a statement from OpenAI.
