---
id: R-FACTORY-011
applies_to: ["shared/host.ts", "shared/real-host.ts", "shared/issue.ts", "shared/lifecycle.ts", "shared/labels.ts", "shared/relationships.ts", "shared/ensure-labels.ts", "shared/manifest.ts", "shared/runner.ts", "trackers/**", "spec/**", "implement/**", "closeout/**", "pr-review/**", ".github/workflows/**", "setup/**", "testing.ts", "contract.ts", ".factory/**"]
status: accepted
---

# The Tracker owns the issue and its Stage

MUST: Reach a repository's issues only through the Tracker interface. Pull requests, branches, checks, and workflows stay on GitHub, outside it.
MUST: Let a Repository config name exactly one Tracker, from the adapters that the base ships: GitHub or Jira. Every issue that the factory reads or writes for that repository lives in it.
MUST: Let the Tracker record and report each issue's Stage and Marks. Outside an adapter, the factory names only Stages and Marks, never a label, a Jira status, or another Tracker field.
MUST: Move an issue by naming the Stage that it expects the issue to leave. The Tracker refuses the move when the issue is no longer in that Stage.
MUST: Treat an Issue reference as opaque. Never parse it, and ask the Tracker for the text and the link that show it to a person.
MUST: Keep the Story marker and every other Mark out of the issue body, so that editing the body never changes what the factory decides.
MUST: Let the Tracker report the last time a person queued an issue and when its body and title last changed. The adapter decides which accounts count as a person, and the factory keeps the rule that decides approval.
MUST: Close the issue in the closeout job when its pull request merges, whatever the Tracker. A pull request body references its issue and never closes it.
MUST: Give each Job's entry point an Issue reference, or nothing for a sweep. The Job reads the Stage again before it acts, and it changes nothing when the issue isn't in a Stage that it handles.
MUST: Give the Tracker credential only to Deterministic jobs. An Agent step never holds it, and it gets issue data only through its input files (R-FACTORY-006).
MUST: In Jira, open each Story as a Sub-task of its Parent. The factory reads a Story's Issue type from its Parent, because a Jira Sub-task always has the Sub-task type.
MUST: In Jira, treat a Blocker as completed only when its status is in the done category and the Repository config lists its resolution as completed (`Done` by default). The `Duplicate` resolution means duplicate. Any other resolution means not planned.
MUST NOT: Declare any trigger except `workflow_call` in a reusable workflow that the package ships. How a Job starts belongs to the Adopter.
MUST NOT: Publish the Tracker interface. Only the in-memory Tracker in Test support and the Repository config's Tracker options join the Published surface.
MUST NOT: Ship the Jira adapter before R-FACTORY-004 and R-FACTORY-005 are replaced with rules that name the Tracker, not GitHub. Until then, GitHub is the only Tracker, and both ADRs hold as written.
SHOULD: Implement every method of the interface in every adapter. Split the interface by capability only when a third Tracker lacks one.

Exception: this ADR lands before its code. A rule that today's code doesn't meet binds that code from the change that carries the rule out, which the Verify section names. Until then, the code keeps its current behavior, such as the Story marker in the issue body and `Closes #N` in a pull request body, and a change that leaves that behavior in place isn't a finding. New code follows every rule that it can meet without that change.

## Why

The factory reached GitHub issues through `FactoryHost.issues` and treated GitHub's model as the domain. A Stage was a set of labels, an Issue reference was a number, a pull request closed its issue with `Closes #N`, and an HTML comment in the body marked a Story. An Adopter whose issues live in Jira couldn't run the factory, even with code on GitHub. This ADR puts one seam between the factory and its Tracker and moves every Tracker-specific choice behind it.

- **Only issues move.** Pull requests, reviews, checks, and Actions stay on GitHub. Making the code host swappable would touch every part of `FactoryHost` and the runtime, and no Adopter needs that.
- **One Tracker per repository.** Mixing Trackers would make every Dependency, Parent, and Story rule span two systems.
- **The Tracker owns the Stage.** Jira labels can't hold a space, and a Jira project may prefer workflow statuses. The lifecycle table stays in the factory and speaks only in events, Stages, and Marks. The GitHub adapter keeps today's label names, so existing repositories see no change. Each move names the Stage that the issue leaves, so two runs can't both claim one issue.
- **Opaque references.** `#12` and `LAB-12` differ in shape, and the factory never needs to know which one it holds.
- **Marks leave the body.** Jira stores a body as Atlassian Document Format, so an HTML comment doesn't survive a round trip. Prose may change slightly in conversion, but nothing that the factory decides on lives in prose.
- **Approval stays a factory rule.** The guard against an agent queuing its own work needs facts: who queued the issue, when, and what changed afterward. Each Tracker can report those facts in its own way.
- **Closeout closes the issue.** Jira doesn't close an issue when a GitHub pull request merges. One closing path for every Tracker means one behavior to test, and the factory controls the close reason that the Blocker rules read.
- **Triggers belong to the Adopter.** A Jira Automation rule, a cron sweep, a GitHub event, and a person can all start a Job. A Job that rereads the Stage is safe to call at any time, so the factory doesn't need to know which one did.
- **The credential stays away from the model.** Agent steps already get issue data through input files (R-FACTORY-005, R-FACTORY-006).
- **Jira Sub-tasks for Stories.** A Sub-task works under any Parent type and allows only one level, which matches the Story rule. Converting the Parent to an Epic would change a type that a person chose.
- **Completed means a resolution that the Repository config lists.** Counting any done status would quietly clear a Blocker that was closed as Won't Do.
- **GitHub first.** R-FACTORY-004 and R-FACTORY-005 name GitHub. They stay true while GitHub is the only Tracker, so the Jira adapter waits for their replacements and no two binding rules disagree.
- **A private interface.** Publishing it would make every change to it a one-way Door. Two adapters must show that the interface is stable before Adopters can write their own.

## Verify

    npm test

`test/adrs.test.ts` checks this ADR's form. One rule has a test today: `test/workflows.test.ts` "keep every agent job in the repository to one secret and no write permission" fails when an agent job holds a Tracker credential.

Each of these Tasks in the [Tracker work](https://github.com/NerdIT-Tech/software-factory/issues/389) carries out a rule, adds its tests, and replaces its line here with their names:

- Issues only through the Tracker interface: [#390](https://github.com/NerdIT-Tech/software-factory/issues/390) adds the interface and the in-memory Tracker, and [#392](https://github.com/NerdIT-Tech/software-factory/issues/392) moves the issue calls. [#401](https://github.com/NerdIT-Tech/software-factory/issues/401) adds an `rg` check to this section for label names and `gh issue` calls outside `trackers/`.
- One Tracker for each Repository config: [#398](https://github.com/NerdIT-Tech/software-factory/issues/398).
- Stages and Marks instead of labels, and a move that names the Stage that the issue leaves: [#391](https://github.com/NerdIT-Tech/software-factory/issues/391) and [#392](https://github.com/NerdIT-Tech/software-factory/issues/392).
- Opaque Issue references: [#393](https://github.com/NerdIT-Tech/software-factory/issues/393).
- Marks outside the issue body: [#394](https://github.com/NerdIT-Tech/software-factory/issues/394).
- The facts that the approval rule needs: [#392](https://github.com/NerdIT-Tech/software-factory/issues/392) for GitHub and [#403](https://github.com/NerdIT-Tech/software-factory/issues/403) for Jira.
- Closing the issue in the closeout job: [#395](https://github.com/NerdIT-Tech/software-factory/issues/395).
- Jobs that reread the Stage: [#396](https://github.com/NerdIT-Tech/software-factory/issues/396).
- No trigger except `workflow_call`: [#397](https://github.com/NerdIT-Tech/software-factory/issues/397).
- Stories and completed Blockers in Jira: [#404](https://github.com/NerdIT-Tech/software-factory/issues/404).

Review covers the rest: that the Tracker interface stays private, that the Jira adapter waits for the replacements of R-FACTORY-004 and R-FACTORY-005, and that every adapter implements every method.
