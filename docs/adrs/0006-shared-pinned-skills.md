---
id: R-FACTORY-006
applies_to: ["prompts/**", "skills/**", ".claude-plugin/**", "shared/prompt.ts", "shared/runner.ts", "shared/skills.ts", "shared/real-host.ts", "shared/run-summary.ts", "implement/jobs.ts", ".github/workflows/factory-*.yml"]
status: accepted
---

# Roles share pinned Skills

MUST: Write each Role contract in the ICM contract form: Inputs, Process, Outputs, and Check. Name every Skill that the Process uses.
MUST: Pin each third-party Skill by its full commit SHA in `.claude-plugin/marketplace.json`. Record next to the pin each ICM invariant that the Skill breaks.
MUST: Use a third-party Skill only when its process fits the role's process. When it doesn't, the Factory base owns the Skill in `skills/<name>/`.
MUST: Write each Skill that the base owns in ICM form. `SKILL.md` is a router of at most 60 lines, its content lives in `references/`, and it ends at a named check.
MUST: Give a run only the Skills that its Role contract names, plus the config Skills that the Repository config grants to the role. Copy each Skill that the base grants at its pinned version into the run directory, and load it with `--plugin-dir`.
MUST: Hide every other Skill from a run, including a config Skill that the Repository config hasn't granted to the role: the Skills and built-in plugins that ship with Claude Code, the Skills and plugins that claude.ai syncs to the run's account, the ones installed for the user, and each Skill and command that the checkout holds under any `.claude/skills/` or `.claude/commands/` directory.
MUST: Let a Repository config add Skills to a Factory role through an optional field that maps the role to Skills that the config's repository holds. A Skill that the config supplies this way is a config Skill.
MUST: Load the base's Skills for a role on every run, whatever the config grants.
MUST NOT: Let a config Skill replace a base Skill. Refuse the config when a config Skill's name equals a base Skill's name.
MUST: Let the Role contract and the base's Skills win over a config Skill wherever they disagree. A config Skill adds constraints and domain know-how.
MUST NOT: Let a config Skill widen permissions. Refuse the config when a config Skill declares its own tool grants or hooks.
MUST: Keep each config Skill's files under a path in the config's `neverEdit` tier. Refuse the config when a config Skill sits outside that tier.
MUST NOT: Let an agent write a config Skill that guides its own run.
MUST NOT: Name a config Skill in a Role contract, including its `requires:` list, because a Role contract is base text and names no adopting repository (R-FACTORY-001). The implementer's report on missing Skills doesn't cover a config Skill.
MUST: Name a config Skill in the run summary as granted, and as invoked when the run invoked it, under the rule for granted Skills.
MUST: Pass a run's long inputs, such as an issue body or review findings, as files in the run directory, which is outside the checkout. Keep placeholders only for short values, such as an issue number or a branch name.
MUST: Publish a summary of each run that has a workspace, `run/run-summary.json`, as a workflow artifact, even when the run or a later step fails. It names the Skills that the run granted and invoked and counts the tool calls, turns, and tokens. A run that the runner stops before it finishes, such as on a timeout, leaves a summary with `"finished": false` and no counts.
MUST: List in a Role contract's `requires:` frontmatter each granted Skill that every run of the role must load. A Skill that the Process loads only in some runs stays out of `requires:`. `requires:` names only Skills that `skills:` grants.
MUST: Report in the implementer's pull request body each Skill in `requires:` that the run summary doesn't list as invoked, and say so when the check can't run: the run left no summary, a malformed summary, or no transcript, or it didn't finish. The report never blocks the pull request.
MUST NOT: Publish a run's transcript or agent log, or copy a tool's input or output into its summary. The summary repeats a tool's name only when it is a known built-in tool, and a Skill's name only when the run granted it.
MUST NOT: Copy a Skill's content into a Role contract.
MUST NOT: Install a whole plugin into a run, or let a run load a Skill that its Role contract doesn't name, except a config Skill that the Repository config grants to the role.

## Deviations from ICM

ICM (Interpretable Context Methodology) treats its invariants as defaults and asks that each break be written down. The factory breaks two:

- **Status lives on disk.** An issue's Stage lives in GitHub labels, because each Flow runs in a separate GitHub Actions job with no shared disk.
- **A check writes `check.md`.** Each Role contract's Check is a deterministic Step that already validates the role's output, such as the `<spec>` parse. Its result sets the Stage.

## Why

Each Factory role carried its own copy of know-how that a person working locally loads as a Skill, for example test-driven development and the two-axis review. The copies drifted from the Skills, so a role and a person worked from different rules. A Skill that both load at one pinned version removes the drift. A full commit SHA pins a third-party Skill the way R-FACTORY-003 pins an action, because a tag can move.

A third-party Skill whose process fights the role's process, such as one that starts sub-agents, asks a user, or publishes to the tracker, would need a Role contract that contradicts it. The base owns such a Skill instead of forking it. A fork would bring back the drift.

A run gets only its named Skills. A Skill that asks a user who isn't there, or that publishes on its own, would otherwise bypass `specApply` and the Door rules (R-FACTORY-002). That holds for a Skill in an adopting repository's checkout as much as for a third-party one, so the run turns those off too. A permission rule can't do this alone: a role that runs with `bypassPermissions` ignores allow rules, and a deny rule on `Skill` would also block the named Skills. A Skill folder that the agent writes during its own run isn't turned off, and the reviewer sees it in the diff.

A Repository config may grant one exception: a config Skill that holds the adopting repository's own know-how, such as its release steps or its data model. The exception keeps the reason for the hiding. The hiding exists so that no Skill bypasses `specApply` and the Door rules, and a config Skill can't, because it only adds to the base's Skills. The base's Skills always load, and a config Skill never replaces one or widens a permission, which is how R-FACTORY-001 limits any Repository config rule. The config grants a config Skill by name, so a Skill that the config doesn't grant stays hidden, as does everything else in the checkout. The Skill's files sit in the `neverEdit` tier, so no agent writes a config Skill that guides its own run. For config Skills, that closes the gap that the earlier paragraph leaves for a Skill folder that an agent writes. The rules for the Skills that the base grants don't change.

A run's summary is the only evidence of which Skills a role used. The transcript would show more, but it holds whatever the agent printed. The implementer and the addresser hold the model credential in their environment, and GitHub masks a secret in a workflow log but not in an artifact, so a transcript stays on the runner.

A run can skip a Skill that its Process names, and nothing else notices, so the implementer's publish job compares the summary with `requires:`. The report goes where the reviewer reads, and it doesn't block: loading a Skill doesn't prove that the run followed it, and a missing transcript isn't the agent's fault.

## Verify

    npm test
