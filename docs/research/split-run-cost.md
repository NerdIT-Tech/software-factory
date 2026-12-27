# What a split run costs compared with one run

This page answers [issue #324](https://github.com/NerdIT-Tech/software-factory/issues/324) for the map in [issue #323](https://github.com/NerdIT-Tech/software-factory/issues/323). It records facts and estimates. A person decides between the options in later tickets.

The facts date from 2026-12-27, at commit `fa63e3b`. They come from the Claude documentation, this repository, and 154 run summaries that the factory published. No model ran for this research, so no split run was measured.

## Short answer

- **The expectation is refuted for the reviewer.** A smaller context saves only cache reads, and those are about 11% of a first review's estimated cost. New context that each run writes to the cache is about 70%. A split repeats some of that writing.
- **Break-even is small.** A median first review breaks even at about 4,100 repeated tokens in total, across all the extra runs. Four runs that each read the diff, the pull request text, and a role prompt probably pass that number.
- **Estimate for four separate review processes:** $0.24 to $0.41, compared with $0.15 for one run. The range assumes that each run needs 25% to 75% of today's new context.
- **The implementer is closer.** Its reads are about 22% of the cost, and break-even is about 17,000 repeated tokens. A clean split into two or three runs that repeat 10% of the context costs about the same as one run. At 25%, three runs cost about 19% more.
- **Subagents aren't cheaper than processes by default.** Each one starts with its own prefix, and the parent adds turns. Their cheaper cache writes offset part of that.
- **The cheapest split shares its reading.** One session reads the common inputs, and each focused run forks from it in the same Job. The estimate is 4% to 11% above one review. The factory doesn't do this today, and nobody has tested it here.
- **Separate Jobs already share part of the cache**: the prefix that comes before the conversation, for up to an hour. They don't share anything that a run reads from files.
- **The spend caps have room.** The largest estimate in the sample is $0.41 for a first review with a $3 cap, and $1.17 for an implement run with a $15 cap.
- **Elapsed time** barely changes when the review runs are parallel Jobs. Each Job in a sequence adds about 30 seconds.

So the split needs to earn its cost through quality or independence. Cost isn't a reason to split.

## Comparison

"Cost" is the estimated change from one median run. Reviews split four ways and implement runs split three ways. The ranges cover 25% to 75% repeated context.

| Question | One run, as today | Separate processes | Subagents in one process | Forks of one shared session |
| :- | :- | :- | :- | :- |
| What each run reads again | Nothing | Its prompt, Skills, and every file that it needs | The same, plus its own system prompt and tools | Its own prompt and files only |
| Shared cache | Within the run | The prefix before the conversation | None by default on the first request | The whole shared session |
| Default cache lifetime on a subscription | One hour | One hour | Five minutes | One hour for a `-p` run |
| First review cost | $0.15 | +59% to +170% | +134% to +204% | +4% to +11% |
| Implement cost | $0.35 | +19% to +76% | +31% to +68% | -4% to +5% |
| Spend cap | One for the run | One for each process | One for the parent and all its subagents | One for each process |
| Turn cap | One for the run | One for each process | `maxTurns` for each definition | One for each process |
| Run summary | Complete | One for each process, if each has its own run directory | Leaves out subagent work | Not checked |

## Measured: what past runs used

The sample is every `review-run-summary` and `implement-run-summary` artifact that hadn't expired and that holds a transcript count, from 2026-12-14 to 2026-12-27. It holds 57 first reviews, 57 follow-up reviews, and 40 implement runs. A first review is one whose `pr.json` says `"situation": "first"`. The other 16 summaries hold no counts, so this page leaves them out.

Each cell shows the median, with the first and third quartiles in parentheses.

| Measure | First review | Follow-up review | Implementer |
| :- | -: | -: | -: |
| Turns | 5 (4 to 6) | 4 (3 to 4) | 15.5 (10 to 19) |
| Output tokens | 2,763 (1,912 to 4,019) | 2,026 (1,533 to 2,738) | 9,624 (4,353 to 15,033) |
| Cache read tokens | 165,925 (118,602 to 217,591) | 116,220 (86,713 to 146,652) | 678,379 (327,930 to 1,053,411) |
| Cache write tokens | 26,613 (20,771 to 34,381) | 22,142 (16,459 to 29,153) | 45,871 (23,957 to 67,172) |
| Agent step, seconds | 24 (17 to 34) | 19 (15 to 23) | 129 (78 to 196) |
| Rest of the agent Job, seconds | 20 (18 to 23) | 19 (16 to 23) | 22 (19 to 25) |
| Wait for a runner, seconds | 6 (5 to 7) | 6 (3 to 8) | 7 (6 to 7) |

- No run in the sample called the `Agent` tool, so the numbers hold no subagent work.
- The reviewer medians are close to the ones in [the earlier evals research](https://github.com/NerdIT-Tech/software-factory/blob/research/agent-evals/docs/research/agent-evals.md#what-a-run-uses-today), which used 13 reviews.
- Cache writes grow with the diff, but not in proportion. A linear fit over the 57 first reviews gives 23,934 tokens plus 0.21 tokens for each byte of diff, with a correlation of 0.61. Most of what a review writes therefore doesn't come from the size of the diff.

### Separate Jobs already share a cache

The summaries show it. In a run with `T` turns that writes `W` tokens to the cache, no request can read more than the tokens cached before the run (`P`) plus `W`, and the first request can read only `P`. So `P` is at least `(reads - (T - 1) × W) / T`.

| Role | Runs where `P` must be above zero | Median lower bound for `P` |
| :- | -: | -: |
| First review | 49 of 57 | 11,618 tokens |
| Follow-up review | 57 of 57 | 14,785 tokens |
| Implementer | 23 of 40 | 5,741 tokens |

Each run is a new process on a new runner, so an earlier run wrote those tokens. A result at or below zero doesn't prove a miss, because the bound is loose for a long run.

The timing fits a one-hour lifetime. For first reviews that started 5 to 60 minutes after the previous factory run, 15 of 16 show a shared prefix. For those that started later than 60 minutes, two of six do.

## Confirmed: how the cache works

### Price

The reviewer and the implementer run on `claude-sonnet-5-5` (`shared/role.ts`). Its prices for each million tokens ([Pricing](https://platform.claude.com/docs/en/about-claude/pricing)):

| Input | Five-minute cache write | One-hour cache write | Cache read | Output |
| -: | -: | -: | -: | -: |
| $2 | $2.50 | $4 | $0.10 | $10 |

A one-hour write costs 40 times as much as a read. A split saves reads and adds writes, so this ratio decides the answer. On models that price a read at 0.1 of the input price instead of 0.05, the ratio is 20.

### Rules

Unless a bullet cites another source, the source is [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).

- **Prefix:** a hit needs content that is 100% identical, up to and including the cached block. A change early in the request loses everything after it.
- **Minimum size:** 512 tokens for Sonnet 5.5. A shorter prompt isn't cached, and the API returns no error.
- **Lifetime:** five minutes by default, or one hour. Each hit renews it at no extra cost.
- **Scope:** organizations never share a cache. On the Claude API, workspaces don't either.
- **Parallel requests:** an entry becomes available only after the first response starts. Runs that start at the same moment can all miss.
- **Output:** caching doesn't change what the model writes or what the output costs.

### Claude Code processes

The source is [How Claude Code uses prompt caching](https://code.claude.com/docs/en/prompt-caching.md).

- A request holds the system prompt and tools, then the project context such as `CLAUDE.md`, then the conversation. File contents and Skills land in the conversation.
- On a subscription within plan usage, a `-p` run asks for the one-hour lifetime. The factory signs in with `CLAUDE_CODE_OAUTH_TOKEN` (`shared/role.ts:7`), and it sets no cache variable.
- The page calls the cache "effectively scoped to one machine and directory", because the system prompt holds the auto memory path and the conversation opens with the directory, platform, and OS version. It then says that the underlying API cache is broader, and that two requests share it when their model, speed, and prefix match.
- The measured sharing fits, because every GitHub-hosted Job uses the same paths. This explanation is an inference.
- On Sonnet 5.5 with a subscription, a change of effort level keeps the cache. A change of model never does.

### Subagents

- A subagent starts its own conversation, with its own system prompt and tools. Its first request doesn't read the parent's cache ([Subagents and the cache](https://code.claude.com/docs/en/prompt-caching.md#subagents-and-the-cache)).
- It loads `CLAUDE.md`, a git status snapshot, and the task message. It doesn't see files that the parent already read ([What loads at startup](https://code.claude.com/docs/en/sub-agents.md#what-loads-at-startup)).
- Its cache lasts five minutes by default, even on a subscription. Its writes therefore cost $2.50 instead of $4.
- A forked subagent inherits the whole parent conversation, so its first request reads the parent's cache. It isn't independent of what the parent read or concluded.
- Dynamic workflows hold matching agents for up to five seconds so that they can share the first agent's prefix ([Prompt caching in a fan-out](https://code.claude.com/docs/en/workflows.md#prompt-caching-in-a-fan-out)). Agents share only when the model, effort, agent type, tools, output schema, and directory match. Four different review concerns as four agent types don't match.
- One observation agrees. In an interactive session on Claude Code 2.1.358 and Opus 5.6, two subagents of the same type started 0.1 seconds apart. Each read zero cached tokens on its first request and wrote about 36,500. That session isn't a factory run, and its prefix is larger than the factory's.

## Confirmed: limits and what the factory permits

- `--max-budget-usd` counts subagent spend. At the cap, a new subagent fails with `Budget limit reached`, and running background subagents stop ([CLI reference](https://code.claude.com/docs/en/cli-reference.md#cli-flags)). Spend can pass the cap by one response, plus what running subagents spend before they stop ([Budget headroom](https://code.claude.com/docs/en/agent-sdk/agent-loop.md#budget-headroom)).
- The list of subagent fields has `maxTurns` and no budget field ([Supported frontmatter fields](https://code.claude.com/docs/en/sub-agents.md#supported-frontmatter-fields)). One concern can use the whole cap.
- The factory's caps apply to one invocation (`shared/role.ts:45-51`). Four processes with today's reviewer setting could spend up to $12, so each one needs its own share of the $3.
- Subagent requests count toward the same plan usage limits ([Subagents](https://code.claude.com/docs/en/sub-agents.md)).
- **The implementer may start subagents today.** It runs with `bypassPermissions`, and no deny rule names `Agent` (`shared/permissions.ts:20` and `shared/permissions.ts:54`).
- **The reviewer probably may too.** It runs with `dontAsk`, which denies only calls that would prompt (`shared/permissions.ts:49-51`), and the start of a subagent doesn't prompt ([Agent tool behavior](https://code.claude.com/docs/en/tools-reference.md#agent-tool-behavior)). The subagent's own calls still meet the permission rules.
- **A run summary misses subagents.** `summarizeTranscript` skips sidechain entries (`shared/run-summary.ts:83`), and `transcriptOf` reads only the main session file (`shared/real-host.ts:454-463`). Claude Code stores subagent transcripts in separate files. R-FACTORY-006 requires the summary to count turns and tokens, so a subagent design needs a change here.
- **Several processes overwrite one summary.** The file name is fixed inside the run directory (`shared/real-host.ts:434` and `shared/real-host.ts:501`), so each run needs its own directory.

## Estimated: the arithmetic

These numbers are estimates. They use the one-hour write price, because the documentation says that a subscription run uses it. The summaries don't record the lifetime.

### One run

Cost is `writes × $4 + reads × $0.10 + output × $10`, for each million tokens. Uncached input is at most a few dozen tokens in each run, so this page ignores it.

| Median run | Writes | Reads | Output | Total |
| :- | -: | -: | -: | -: |
| First review | $0.106 | $0.017 | $0.028 | $0.151 |
| Follow-up review | $0.089 | $0.012 | $0.020 | $0.120 |
| Implementer | $0.183 | $0.068 | $0.096 | $0.348 |

Over all the runs of a role, instead of the median, reads are 11% of the first reviews' cost, 10% of the follow-up reviews' cost, and 22% of the implementer's.

### Break-even

The most that any split can save is every cache read. Divide that by the write price to get the number of repeated tokens that cancels the saving:

- First review: `165,925 × 0.10 / 4` = 4,148 tokens, or 16% of what the run writes.
- Follow-up review: `116,220 × 0.10 / 4` = 2,906 tokens, or 13%.
- Implementer: `678,379 × 0.10 / 4` = 16,959 tokens, or 37%.

This limit is generous to the split, because a real split still reads its cache. With the five-minute write price, the first review breaks even at 6,637 tokens.

For scale, the reviewer's prompt and its two Skills are about 17 KB of text, and the median diff in the sample is 13 KB. A review split four ways has three extra runs, so each one can repeat about 1,400 tokens before the split costs more.

### Split runs

The model splits a run into `k` runs. A fraction `f` of the new context goes to every run, and the rest divides evenly. It assumes:

- The shared prefix is 15,000 tokens, close to the follow-up reviews' lower bound, and it is already cached for processes.
- Total output stays the same. That favors the split, because each run has its own reasoning and its own final message.
- A process or subagent takes at least three turns, and a fork at least two.
- Each subagent writes its own 15,000-token prefix at the five-minute price. The parent writes 8,000 tokens over three turns.
- In a forked design, the first session reads the `f` part once.

First review, four ways, compared with $0.151:

| Repeated context | Processes | Subagents | Forks of a shared session |
| -: | -: | -: | -: |
| 0% | $0.157 (+4%) | $0.299 (+98%) | $0.151 (0%) |
| 25% | $0.240 (+59%) | $0.352 (+134%) | $0.157 (+4%) |
| 50% | $0.323 (+114%) | $0.405 (+169%) | $0.162 (+8%) |
| 75% | $0.406 (+170%) | $0.459 (+204%) | $0.168 (+11%) |

Implementer, three ways, compared with $0.348:

| Repeated context | Processes | Subagents | Forks of a shared session |
| -: | -: | -: | -: |
| 0% | $0.316 (-9%) | $0.393 (+13%) | $0.319 (-8%) |
| 25% | $0.414 (+19%) | $0.457 (+31%) | $0.335 (-4%) |
| 50% | $0.512 (+47%) | $0.521 (+50%) | $0.350 (+1%) |
| 75% | $0.610 (+76%) | $0.584 (+68%) | $0.366 (+5%) |

The same process model over each past run, instead of the median, gives these counts:

| Split | Repeated context | Runs that would cost less |
| :- | -: | -: |
| First review, four ways | 10% | 0 of 57 |
| Implementer, two ways | 10% | 31 of 40 |
| Implementer, three ways | 10% | 13 of 40 |
| Implementer, two ways | 25% | 1 of 40 |
| Implementer, three ways | 25% | 0 of 40 |

The owner's expectation holds in one case: a long implement run whose parts share very little. The longest one in the sample had 37 turns and 3.1 million cache reads, for an estimated $1.17. Three runs with no overlap would cost about 15% less, and with 25% overlap about 6% more.

### Cost levers that aren't the split

- **A cold prefix** costs about $0.06 for each process, and a warm one costs $0.0015. Parallel Jobs after an idle hour can each pay it.
- **The cache lifetime.** Five-minute writes would save about $0.04 on a median first review. A cold prefix would then cost about $0.04 whenever more than five minutes pass between runs. For first reviews, 22 of 57 started after such a gap. The net saving is small.
- **A cheaper model or a lower effort for one concern** changes every price in the table. It needs an Eval, and a different model shares no cache with the others.

### Elapsed time

- **Parallel review Jobs:** the review takes as long as its slowest run, which can't be shorter than one start and one answer. The shortest first review in the sample took 11 seconds and the median took 24. A split saves at most a few seconds of a flow whose median is 163 seconds. Each Job also uses about 20 seconds of runner time for setup.
- **Implementer Jobs in sequence:** each extra Job adds about 29 seconds for setup and the wait for a runner. Three Jobs add about one minute to a median of 265 seconds, before any extra reading.
- **Several runs in one Job:** they skip the extra setup. In sequence, their agent times add up.

## What this means for the design

These points are inferences for the ticket about [whether a focused run is a Job, a Step, or a subagent](https://github.com/NerdIT-Tech/software-factory/issues/326).

- **A Job for each concern** gives separate limits, summaries, and retries, and it needs no change to how the factory counts tokens. It repeats the most context.
- **Several agentic Steps in one Job** cost the same as Jobs when each starts a new session. They save the setup time. Only a shared machine makes the forked design simple, because a fork needs the first session's transcript file.
- **Forks of a shared session** cost the least. The first session must read only neutral inputs, such as the diff, the Spec, and the standards. A test author and a code author that fork from it stay independent of each other. Each fork still carries the full shared context, so this design gives up the smaller context.
- **Subagents** cost the most for reviews, share one spend cap, and leave the run summary incomplete. The model also decides whether to start them.
- **Fewer runs cost less.** Each run that needs most of the diff and the standards adds close to one more review.
- **What each run reads decides the cost.** Before a split ships, its contract needs to say which files each run reads. A concern that skips `GLOSSARY.md` and the ADRs saves more than one that only has a shorter prompt.

Claude Code supports the fork with `--resume <id> --fork-session` ([CLI reference](https://code.claude.com/docs/en/cli-reference.md#cli-flags)), and Sandcastle 0.18.0 exposes `resumeSession` and `forkSession` in its types (`node_modules/@ai-hero/sandcastle/dist/index.d.ts`). The factory uses neither.

## How to repeat the measurements

1. List the artifacts with `gh api repos/<owner>/<repo>/actions/artifacts --paginate`. Keep `review-run-summary`, `implement-run-summary`, and `review-input`.
2. Download each one into its own directory. Join a review to its `pr.json` by run ID.
3. Read the job and step times from `gh api repos/<owner>/<repo>/actions/runs/<id>/jobs`.

The artifacts expire, so a later run of these steps gives a different sample.

## Unconfirmed

- **The real cost of a split.** Every split number is a model. Only paid runs, such as an Eval of one split review, can confirm it.
- **How much context each concern repeats.** No summary records which files a run read. The 25% to 75% range is a judgment.
- **Whether a split changes the output.** More runs can write more reasoning in total, or less. Output is 19% of the first reviews' cost and 30% of the implementer's.
- **How plan usage weighs cache reads and writes.** The documentation says that cached history still draws usage. No page that this research read gives a formula. Dollar estimates may not match how fast a split uses the plan's limits.
- **Which cache lifetime the factory's runs get.** The documentation and the timing both point to one hour. A run's `usage.cache_creation` field would settle it.
- **Whether `--max-turns` on the parent counts subagent turns.** The CLI reference doesn't say.
- **Whether a fork works in the factory's setup.** The runner starts Claude Code with no sandbox, and the forks would need the same tools, directory, and model for the cache to match.
- **The size of a subagent's prefix in a factory run.** The model assumes 15,000 tokens.
- **Whether the reviewer can start a subagent in practice.** The documentation implies it, and no run has tried.
