# The adoption order that the AI-native SDLC playbook gives

Research for issue #252, which belongs to the map in issue #250. Sources read on December 24, 2026. This document reports what the sources say. It doesn't recommend what the factory adopts.

## Short answer

- **Five plays need nothing first**: Capture intent, `CLAUDE.md`, Feedback loop, Hooks, and Plan mode. You can start with any of them.
- **In the web graph, the rest follow in this order**: Skills, Subagents, and Evals come next. Requirements and design, and PR review, follow. CI/CD comes after PR review, and Closing the loop comes last.
- **The playbook publishes two different graphs.** The web article and the PDF disagree on whether Evals come before PR review. The web graph says yes. The PDF graph has no such arrow, and neither version's prose lists Evals as a prerequisite of PR review.
- **Both graphs contradict the prose on Skills.** They draw a required arrow from `CLAUDE.md` to Skills, but the prose says that a skill doesn't depend on `CLAUDE.md`.
- **The end of the article adds one play, not a new starting point.** Recurring codebase scans is in the web article only, and in neither graph.
- **The companion guide picks the start differently.** Meet six prerequisites, agree on targets, find the playbook stage where work waits longest, and fix that one with one team.

"Playbook stage" means the playbook's Plan, Design, Build, Test, Deploy, or Maintain. A Stage in `GLOSSARY.md` is something else.

## Sources

| Short name | Source | Version |
| --- | --- | --- |
| Web | [The AI-native SDLC playbook](https://claude.com/resources/articles/the-ai-native-sdlc-playbook) | Dated August 21, 2026 |
| Web graph | [Dependency graph image in the article](https://assets.claude.com/4c40f7b7577eb3ddfc1cce14a11ac6667be05c8c.png) | No date shown |
| PDF | [PDF of the playbook](https://assets.claude.com/5f640b0ae71b855ddd9989d43952da707f62866f.pdf), 54 pages. The graph is Figure 3, on page 9. | File metadata says September 23, 2026 |
| Companion | [The path to an AI-native SDLC: where and how to start](https://claude.com/resources/articles/the-path-to-an-ai-native-sdlc-where-and-how-to-start) | Dated December 17, 2026 |

## The dependency graph

An arrow from A to B means "adopt A before B". The PDF legend defines a dotted arrow as "helps, not required". The web graph also has dotted arrows, but no legend, so this document assumes that they mean the same.

| From | To | Web graph | PDF graph | The target play's prose prerequisites |
| --- | --- | --- | --- | --- |
| Capture intent | Requirements and design | Required | Required | Agrees |
| Skills | Requirements and design | Required | Required | Agrees: policies written as skills |
| `CLAUDE.md` | Skills | Required | Required | **Conflicts**: helps, not required |
| `CLAUDE.md` | Subagents | Required | Required | Agrees |
| Feedback loop | Subagents | Dotted | Dotted | Agrees: helps |
| `CLAUDE.md` | Evals | Required | Required | Agrees |
| Feedback loop | Evals | Required | Required | Agrees |
| Evals | PR review | **Required** | **No arrow** | Not listed |
| `CLAUDE.md` | PR review | No direct arrow; implied through Evals | Required | Agrees with the PDF |
| Skills | PR review | Dotted | Dotted | Agrees: needed only if the review enforces written policies |
| PR review | CI/CD | Required | Required | Agrees |
| Hooks | CI/CD | Required | Required | Agrees |
| Capture intent | Closing the loop | Required | Required | Agrees |
| CI/CD | Closing the loop | Required | Required | Agrees: a rollback path |
| PR review | Closing the loop | No direct arrow; implied through CI/CD | Required | Agrees with the PDF |
| Hooks | Closing the loop | No direct arrow; implied through CI/CD | Required | Agrees with the PDF |
| Requirements and design | Plan mode | No arrow | Dotted | Partly agrees: `intent.md` or `spec.md`, if one exists |
| `CLAUDE.md` | Plan mode | No arrow | Dotted | Agrees: helps |

The web graph has 11 required and two dotted arrows. The PDF graph has 13 required and four dotted arrows.

### The order in tiers

The web graph numbers its rows from 1 to 5 and labels the first row "Start anywhere". The PDF graph groups plays by playbook stage and has no row numbers, so its tiers here are derived from its required arrows.

| Tier | Web graph (as drawn) | PDF graph (derived) |
| --- | --- | --- |
| 1 | Capture intent, `CLAUDE.md`, Feedback loop, Hooks, Plan mode | The same |
| 2 | Skills, Subagents, Evals | Skills, Subagents, Evals, **PR review** |
| 3 | Requirements and design, **PR review** | Requirements and design, **CI/CD** |
| 4 | CI/CD | **Closing the loop** |
| 5 | Closing the loop | None |

The playbook says that adoption order and playbook stage order aren't the same. It also says that its steps are modular, and that organizations can transform the playbook stages in different orders. A separate rule covers the running process: each accepted artifact triggers the next playbook stage. People prompt each step by hand first, and automate the triggers later (Web, "Plays"; PDF, pages 8 and 9).

## Every play

The prerequisites come from each play's "Prerequisites" line, not from the graphs. "Not stated" means that the source has no such field for the play. The playbook has no "artifact" or "human gate" field, so those two columns come from each play's steps and governance text.

### Plays in the graphs

| Play | Playbook stage | Prerequisites | Artifact | Human gate | Leading indicator | Lagging indicator | PDF pages |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Capture as `intent.md` | Plan | None | `intent.md` | The product owner accepts or rejects it, recorded as a merge or a closed review | Time from the first conversation to a committed `intent.md` | Share of `intent.md` files that the product owner accepts, and the number of changes to `intent.md` after the first `spec.md` commit | 11–13 |
| Requirements and design | Design | `intent.md`, and the brand, security, compliance, and UX policies written as skills | `spec.md`, committed beside `intent.md` | The product owner signs off the spec, resolves flagged concerns with policy owners, and consults a technical lead on higher-risk work | Time between the `intent.md` commit and the `spec.md` commit | Number of `spec.md` commits after the first `plan.md` commit | 15–17 |
| Plan mode as the default starting point | Build | `intent.md` or `spec.md`, if one exists. `CLAUDE.md` helps. | `plan.md` | The engineer accepts the plan before any edit. A tech lead or architect approves higher-risk work. | Share of changes that merge from the first implementation pass, and time from plan approval to merge | Rework cycles per change, and how often the merged diff matches `plan.md` | 19–21 |
| `CLAUDE.md` | Build | None | `CLAUDE.md` at the repository root | Code owners approve changes in PR review | How often Claude repeats a mistake that the file should have prevented | Time to the first merged PR for a new team member | 23–24 |
| Skills as institutional knowledge | Build | None. `CLAUDE.md` helps. | `SKILL.md` in `.claude/skills/<name>/`, or a plugin | The policy owner signs off each skill change | Time from the approval of a policy change to the merge of the updated skill | PR review findings that cite the policy, which should fall toward zero | 25–26 |
| Parallel sessions and subagents | Build | `CLAUDE.md`. The feedback loop helps. | Subagent definitions in `.claude/agents/` | No approval stated. The engineer steers and reviews every session. | Concurrent sessions per engineer while review quality holds, and the share of the day spent steering instead of waiting | Changes merged per engineer per week, read beside the rework rate | 27–29 |
| Give Claude a feedback loop | Test | None | Verification block in `CLAUDE.md`, and the test, build, or screenshot output | The code owner who reviews the PR | First-pass CI success rate for agent-written changes | Review time per PR, and change failure rate | 31–33 |
| Continuous evals in CI | Test | `CLAUDE.md` and the feedback loop | Eval suite of 20 to 50 real tasks, and the CI workflow that runs it | The team that owns the configuration change approves it. The pass rate is a merge check. | Eval pass rate over time, and time for a production incident to become a permanent eval | Regressions caught in CI compared with regressions found in production | 34–35 |
| AI in the PR review loop | Deploy | An updated `CLAUDE.md`; skills, if the review enforces written policies; and defined subagents | `REVIEW.md`, and the findings in the PR history | A code owner approves through branch protection. Findings alone neither approve nor block. | Time to first review, and the share of review comments resolved with no human change to the branch | Defects and vulnerabilities caught before merge compared with those that reach production | 37–39 |
| Hooks as approval gates | Deploy | None | Hook configuration in `.claude/settings.json` or managed settings, and the hook script | The approver that the gate names, such as a release manager, or an approved change ticket | Time spent waiting on each gate | Gate violations that reach production, before and after hooks | 40–44 |
| CI/CD integration and deployment | Deploy | PR review and hooks as approval gates | Pipeline steps. Anything that the agent writes arrives as a PR. | A named release manager authorizes each production release | Share of pipeline failures triaged without paging a person | The DevOps Research and Assessment (DORA) measures | 44–46 |
| Closing the loop | Maintain | `intent.md`, PR review, hooks as an action boundary, and a CI/CD rollback path | The detection script, `bands.yaml`, and a diagnosis written as `intent.md` | The service owner or on-call engineer triages each finding. Fixes go through PR review, and runbooks are approved in advance. | Time from a band breach to an `intent.md` in the triage queue | Share of findings that become merged fixes, and repeat incidents of the same class | 49–51 |

### Plays and sections outside the graphs

Only Recurring codebase scans has the full set of play fields. The other three are short sections with no prerequisites or indicators.

| Play or section | Playbook stage | Prerequisites | Artifact | Human gate | Leading indicator | Lagging indicator | Where |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Recurring codebase scans | Maintain | PR review, hooks as approval gates, and the `intent.md` format for findings too large for one PR | The scan history. A small finding becomes a PR, and a larger one becomes an `intent.md`. | People triage findings and give a reason for each dismissal. Fixes go through PR review. | Share of connected repositories on a schedule, and time from a reported finding to a patch in PR review | Vulnerabilities found by scans compared with those found in production or reported externally, and the trend in findings per scan | Web only |
| Claude Code on auto mode | Build | Not stated as a field. The text ties routine use to a tuned `CLAUDE.md`, policy skills, blocking hooks, and a runnable test suite. | Not stated | The engineer approves the plan, and then reviews artifacts instead of each edit | Not stated | Not stated | Web; PDF page 21 |
| Hooks as build-time guardrails | Build | Not stated | Not stated as a field. It describes hooks that protect paths, run formatters, and keep credentials out of the diff. | None by design. Hooks that ask a person belong in Deploy. | Not stated | Not stated | Web; PDF page 27 |
| Claude on call with Claude Tag | Maintain | Not stated | The channel record, a post-mortem in a lessons file, and a PR or an `intent.md` | Human authorization in the channel. A small fix goes through PR review. | Not stated | Not stated | Web; PDF page 52 |

The playbook also has two supporting sections that aren't plays: a sidebar on legacy systems and the source of truth, and an example of managed settings for a regulated enterprise.

## What the end of the article adds

The last 13,500 characters of the web article start inside "Maintenance and closing the loop". They add these points:

- Closing the loop starts with **one metric** that has a stable rolling baseline. Detection is deterministic, with no model involved. The response tier decides what Claude can do: log only, diagnose with read-only access, or act through a PR or a runbook that was approved in advance.
- Each fix from an incident or a scan **adds an eval**. Evals therefore feed the Maintain plays, although neither graph has an arrow from Evals to Closing the loop.
- Recurring codebase scans start with a full scan of the **most critical repositories** as a baseline, and a schedule per project follows. The hosted version needs a Claude Enterprise organization.
- "Closing thoughts" has **no advice about where to start**. It restates that human judgment stays central.
- The resources list gives a rough **rollout order for controls**: organization setup, settings, server-managed settings, permissions, sandboxing, hooks, skills, plugins, managed MCP, and then enterprise deployment, network, monitoring, analytics, compliance, and security documentation. The list orders documentation for a platform team. It isn't an order for the plays.

## What the companion adds about where to start

The companion's rule is to find where work waits longest, fix that with one team, and move on. It doesn't mention the dependency graph.

### Before you begin

The companion lists six conditions that at least one team must meet:

1. The team uses Claude Code on real work every week, so Build comes first.
2. Agents can read and check the codebase and ticket systems. A corrected repository map and a short, shared `CLAUDE.md` are its examples.
3. Sessions export telemetry on usage, cost, and tool failures.
4. Limits on what agents can reach exist before agents get more autonomy.
5. Tests and the build run with one command, checks repeated by hand become a verification skill, and Claude can query at least one internal system.
6. A named person or team owns the rollout, and a senior leader champions it.

### The three steps

1. **Agree on targets.** Pick one number for speed and one for quality. Sort recent changes into exploration, routine, and critical. Build a small eval set from incidents, reverts, and bugs that review missed. Assign owners.
2. **Find the bottleneck.** Measure the wait at each playbook stage over the last one to three months. Pick the longest wait that has a willing owner. Place the playbook stage on a scale: crawl (people prompt), walk (people approve), or run (people set limits). The companion's example has review as the longest wait and moves it up one level, from crawl to walk.
3. **Fix it on one real change.** Prompt by hand, and automate only what works reliably. Write a policy as a skill before you enforce it, and use a hook for each rule with no exceptions. Run a new agent in shadow mode first: grade it on the eval set, and compare its output with people's decisions.

After 30 days, compare the result with the baseline. If speed meets the target and reverts don't rise, add more teams. Then look for the next bottleneck. The companion cites one Anthropic security leader's experience that test and CI is the most painful one.

For an old codebase, the companion says to start with a small task, such as test coverage, on-call triage, or one migration, and not with the most fragile system. For a monorepo, it says to start with one package or subsystem.

## Conflicts

### Between the two graphs

- **Evals and PR review.** Only the web graph requires Evals before PR review. This one arrow moves PR review, CI/CD, and Closing the loop one tier later.
- **Plan mode.** The PDF graph shows two dotted arrows into Plan mode. The web graph shows none.
- **Direct arrows.** The PDF graph draws three required arrows that the web graph leaves out: `CLAUDE.md` to PR review, PR review to Closing the loop, and Hooks to Closing the loop. The order still holds in the web graph through other plays, so this difference changes nothing.

### Between the graphs and the prose

- **Skills.** Both graphs require `CLAUDE.md` first. The prose says "None required".
- **Evals before PR review.** The web graph requires it, but the PR review prerequisites don't mention evals.
- **Subagents before PR review.** The prose lists "defined subagents" as a prerequisite of PR review. Neither graph has an arrow from Subagents to PR review.
- **Plan mode.** The prose names `intent.md` or `spec.md`. The PDF graph shows only the play that produces `spec.md`, and the web graph shows neither.
- **The PDF caption.** It says to start with a "clay" play because nothing points into it. The entry plays are blue in the PDF, and dotted arrows point into one of them, Plan mode.
- **Missing plays.** Recurring codebase scans states prerequisites but is in neither graph. "Hooks" in both graphs carries the Deploy label, so neither graph places build-time hooks.

### Between the companion and the graphs

- **How to choose a start.** The graphs let you start with any of five plays. The companion lets the longest wait decide, after its six conditions are met.
- **Evals.** The companion asks for a small eval set in Step 1, before you pick a bottleneck. Both graphs put Continuous evals in CI after `CLAUDE.md` and the feedback loop. The companion's set is a small sample, not a CI suite, so the two can coexist.
- **Skills and hooks.** The companion says to write a policy as a skill before you enforce it. Both graphs let you adopt Hooks first, with no arrow from Skills.

## What wasn't confirmed

- **Which graph is current.** Neither source explains the difference. The PDF metadata date is later than the article's date, but the web text has content that the PDF lacks, such as the scans play. The image has no date.
- **What dotted arrows mean in the web graph.** It has no legend.
- **One arrow in the PDF.** The line from `CLAUDE.md` to PR review passes behind a corner of the Evals box. It starts at `CLAUDE.md`, separately from the arrow into Evals, and the prose supports that reading.
- **Some diagrams in the companion.** This research read only the text descriptions of four: the two animated ones, on work that flows through the playbook stages and on Claude Ship, and the ones on risk tiers and on who does what.
- **Linked pages.** This research didn't read the pages that the three sources link to.

Every PDF page rendered, and all the text of the three sources was readable.
