---
id: R-FACTORY-006
applies_to: ["prompts/**", "skills/**", ".claude-plugin/**", "shared/prompt.ts", "shared/runner.ts", "shared/real-host.ts", "shared/run-summary.ts", "implement/jobs.ts", ".github/workflows/factory-*.yml"]
status: accepted
---

# Roles share pinned Skills

MUST: Write each Role contract in the ICM contract form: Inputs, Process, Outputs, and Check. Name every Skill that the Process uses.
MUST: Pin each third-party Skill by its full commit SHA in `.claude-plugin/marketplace.json`. Record next to the pin each ICM invariant that the Skill breaks.
MUST: Use a third-party Skill only when its process fits the role's process. When it doesn't, the Factory base owns the Skill in `skills/<name>/`.
MUST: Write each Skill that the base owns in ICM form. `SKILL.md` is a router of at most 60 lines, its content lives in `references/`, and it ends at a named check.
MUST: Give a run only the Skills that its Role contract names, copied at their pinned version into the run directory and loaded with `--plugin-dir`.
MUST: Hide every other Skill from a run: the Skills and built-in plugins that ship with Claude Code, the Skills and plugins that claude.ai syncs to the run's account, the ones installed for the user, and each Skill and command that the checkout holds under any `.claude/skills/` or `.claude/commands/` directory.
MUST: Pass a run's long inputs, such as an issue body or review findings, as files in the run directory, which is outside the checkout. Keep placeholders only for short values, such as an issue number or a branch name.
MUST: Publish a summary of each run that has a workspace, `run/run-summary.json`, as a workflow artifact, even when the run or a later step fails. It names the Skills that the run granted and invoked and counts the tool calls, turns, and tokens. A run that the runner stops before it finishes, such as on a timeout, leaves a summary with `"finished": false` and no counts.
MUST: List in a Role contract's `requires:` frontmatter each granted Skill that every run of the role must load. A Skill that the Process loads only in some runs stays out of `requires:`. `requires:` names only Skills that `skills:` grants.
MUST: Report in the implementer's pull request body each Skill in `requires:` that the run summary doesn't list as invoked, and say so when the check can't run: the run left no summary, a malformed summary, or no transcript, or it didn't finish. The report never blocks the pull request.
MUST NOT: Publish a run's transcript or agent log, or copy a tool's input or output into its summary. The summary repeats a tool's name only when it is a known built-in tool, and a Skill's name only when the run granted it.
MUST NOT: Copy a Skill's content into a Role contract.
MUST NOT: Install a whole plugin into a run, or let a run load a Skill that its Role contract doesn't name.

## Deviations from ICM

ICM (Interpretable Context Methodology) treats its invariants as defaults and asks that each break be written down. The factory breaks two:

- **Status lives on disk.** An issue's Stage lives in GitHub labels, because each Flow runs in a separate GitHub Actions job with no shared disk.
- **A check writes `check.md`.** Each Role contract's Check is a deterministic Step that already validates the role's output, such as the `<spec>` parse. Its result sets the Stage.

## Why

Each Factory role carried its own copy of know-how that a person working locally loads as a Skill, for example test-driven development and the two-axis review. The copies drifted from the Skills, so a role and a person worked from different rules. A Skill that both load at one pinned version removes the drift. A full commit SHA pins a third-party Skill the way R-FACTORY-003 pins an action, because a tag can move.

A third-party Skill whose process fights the role's process, such as one that starts sub-agents, asks a user, or publishes to the tracker, would need a Role contract that contradicts it. The base owns such a Skill instead of forking it. A fork would bring back the drift.

A run gets only its named Skills. A Skill that asks a user who isn't there, or that publishes on its own, would otherwise bypass `specApply` and the Door rules (R-FACTORY-002). That holds for a Skill in an adopting repository's checkout as much as for a third-party one, so the run turns those off too. A permission rule can't do this alone: a role that runs with `bypassPermissions` ignores allow rules, and a deny rule on `Skill` would also block the named Skills. A Skill folder that the agent writes during its own run isn't turned off, and the reviewer sees it in the diff.

A run's summary is the only evidence of which Skills a role used. The transcript would show more, but it holds whatever the agent printed. The implementer and the addresser hold the model credential in their environment, and GitHub masks a secret in a workflow log but not in an artifact, so a transcript stays on the runner.

A run can skip a Skill that its Process names, and nothing else notices, so the implementer's publish job compares the summary with `requires:`. The report goes where the reviewer reads, and it doesn't block: loading a Skill doesn't prove that the run followed it, and a missing transcript isn't the agent's fault.

## Verify

    npm test
