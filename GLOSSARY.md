# Software factory

The software factory runs Claude agents through GitHub Actions to write specs, implement them, and review and fix pull requests. This repository holds the Factory base that every repository running the factory shares.

## Language

**Software factory**:
The GitHub Actions workflows that run Claude agents on a repository to write specs, implement them, and review and fix pull requests. A person decides what to build, and a person merges a pull request unless its Slice is at a Rung where the factory decides.
_Avoid_: bot, automation, pipeline

**Factory base**:
Everything in this repository except the Repository config: the jobs, shared code, prompts, and tests that every repository running the factory shares. It is the package `@nerdit-tech/software-factory`, and it names no adopting repository.
_Avoid_: engine, framework

**Org layer**:
The org-wide rules that apply to every repository that runs the factory. A Repository config can add rules and tighten Org layer rules, but never contradicts them. It doesn't exist yet. It will come from the organization's shared ADR repository.
_Avoid_: global config, defaults

**Repository config**:
The `.factory/` directory in one repository, which holds that repository's settings for the Factory base: tiers, door rules, commands, and prompt context. It imports from the base only through the contract and testing entry points.
_Avoid_: settings, factory config

**Tracker**:
The system that holds a repository's issues, such as GitHub Issues or Jira. A Repository config names exactly one Tracker, and every issue that the factory reads or writes for that repository lives in it. Pull requests, branches, checks, and workflows stay on GitHub whatever the Tracker is.
_Avoid_: ticket system, issue tracker, backlog

**Issue**:
One item in the Tracker. A Candidate, a Spec, a Parent, and a Story are each an issue at a different point in its life.
_Avoid_: ticket, work item, card

**Issue reference**:
The Tracker's identifier for one issue, such as `#12` on GitHub or `LAB-12` on Jira. The factory passes it through and never parses it. The Tracker also gives the text and the link that show it to a person.
_Avoid_: issue number, issue key, issue id

**Adopter**:
A person who runs the factory on their own repository and writes its Repository config. An Adopter sees only the Published surface.
_Avoid_: implementer (reserve for the Factory role), maintainer, customer

**Maintainer**:
A person who changes the Factory base in this repository.
_Avoid_: owner, adopter

**Factory role**:
One kind of agent that the factory runs, such as the specifier, implementer, reviewer, addresser, or retrospector. Each has a Role contract, a model, an effort level, and a spend limit.
_Avoid_: agent (reserve for the running process), persona

**Role contract**:
The stable instructions for one Factory role. It names the role's inputs for one run, the process steps and the Skills each one uses, the outputs, and the one Check that ends the run. It holds what is unique to the role, and the Skills hold the know-how that roles and people share.
_Avoid_: prompt, stage contract (Stage is an issue's lifecycle position)

**Skill**:
A named, reusable body of know-how that an agent loads on demand, such as test-driven development or reviewing a change against standards. A person working locally and a Factory role load the same Skill at the same version. A Skill holds no data from one run. It comes from one of three sources: a third-party Skill pinned to a version, one that the Factory base owns, or a config Skill, which a Repository config supplies from its own repository and grants to a named role. A config Skill adds to the base's Skills and never replaces one.
_Avoid_: prompt (reserve for a role's prompt), plugin, tool

**Candidate**:
A short issue that describes a change someone wants. It is a note, not a Spec, and a person decides whether to ask for a Spec. Despite its name, the candidate mark records that an issue's Spec is ready and waits for a person to queue it. A Candidate without a Spec doesn't carry it.
_Avoid_: feature request, suggestion, ticket

**Spec**:
The body of an issue after the specifier expands it. A Spec targets exactly one scope, which the Repository config defines, and never several at once.
_Avoid_: ticket, requirements document, feature request

**Spec scope**:
The behavior that a Spec's user stories, acceptance criteria, and testing decisions require. The Spec's "Out of scope" section is binding. The implementer builds the Spec scope and nothing more, and the reviewer reports anything beyond it. When a Spec has Stories, each pull request covers one Story. That Story's Spec scope is its user story and acceptance criteria, plus the Parent's testing decisions that test them. The Parent's "Out of scope" section binds the Story. Work from another Story is out of scope.
_Avoid_: requirements, boundary

**Spec template**:
The set and order of sections that a Spec has. A rule in the Repository config picks the template from the Candidate's Issue type. A bug gets a shorter template than other changes. A Spec with Stories also uses the Story template, which defines the sections of each Story. The Parent keeps only the sections that its Stories share.
_Avoid_: spec format, spec schema

**Behavior change**:
A difference in the result that a user of the repository sees in some situation, before and after a change. Adding, changing, or removing behavior counts, and so does fixing a bug that a user can see. A refactor doesn't.
_Avoid_: new behavior, new feature

**Behavior criterion**:
An acceptance criterion that states one expected behavior: the situation, the action, and the result that a user sees. The other acceptance criteria are checks, such as a command that must pass.
_Avoid_: scenario, requirement

**Test layer**:
One of three kinds of test, set by whose view the test takes: behavior, integration, or unit. A case belongs to the highest layer that can observe it reliably, in that order. A tool, a speed, or a directory doesn't decide the layer.
_Avoid_: test type, test level, tier (reserve it for the Repository config's path tiers)

**Behavior test**:
A test that checks a result that a user of the repository can see, in that user's terms.
_Avoid_: acceptance test, end-to-end test, feature test

**Integration test**:
A test that checks that several of a repository's own parts work together, at a seam that a user doesn't see.
_Avoid_: system test, end-to-end test

**Unit test**:
A test that checks one module through its own interface.
_Avoid_: small test

**Test author**:
The Factory role that writes the behavior and integration tests before the code exists. It runs only when the Spec has a case for it.
_Avoid_: tester, QA

**Code author**:
The implementer's run, which writes the production code and its unit tests, test-first. When no test author runs, it writes every test.
_Avoid_: coder, developer

**Test handoff**:
What the test author gives the code author: the committed tests and stubs, and a list that ties each test to its criterion.
_Avoid_: test contract, artifact

**Issue type**:
The Tracker's own classification of an issue, such as Bug or Feature, which the Tracker's owner defines, not the factory. It picks the issue's Spec template and the Conventional Commit type of its pull request. It isn't a label. A Story whose Tracker gives it a fixed type of its own, such as a Jira Sub-task, takes its Parent's Issue type.
_Avoid_: kind, category

**ADR**:
A file in `docs/adrs/` that records a decision as Rules. It has an id such as `R-FACTORY-002`, an `applies_to` list of globs, an ADR status, and the sections Why and Verify. A person's merge of the pull request that adds it accepts it.
_Avoid_: RFC, design doc

**Rule**:
One line of an ADR that starts with `MUST:`, `MUST NOT:`, or `SHOULD:`. An agent that works on a path in an ADR's `applies_to` follows the Rules of that ADR when its ADR status binds.
_Avoid_: guideline, policy, requirement

**ADR status**:
The one value in an ADR's `status` field: `proposed`, `accepted`, `superseded`, or `deprecated`. It says whether the ADR binds. `AGENTS.md` says which statuses bind. It isn't a Stage, which is an issue's lifecycle position.
_Avoid_: stage, state, phase

**Stage**:
Where an issue is in the factory's lifecycle. The Tracker records it and reports it, and the factory never sees how the Tracker stores it.
_Avoid_: status (reserve it for ADR status), state, phase

**Mark**:
A fact about an issue that sits alongside its Stage and never changes it, such as Parked, the Story marker, the candidate mark, the retro mark, a strength, or a Spec's scope. The Tracker records it, and the factory never sees how.
_Avoid_: label, tag, flag

**Blocked**:
The stage of an issue that the factory won't move forward on its own, because the specifier or the implementer failed a second time, the agent stopped on purpose, or the issue's pull request closed without merging. A person decides what happens next, either by requesting a Spec or by queuing the issue. It isn't the same as Waiting, which comes from a Blocker that isn't cleared, either the issue's own or one that belongs to its Parent. A Parent also becomes Blocked when the factory refuses a request for a new Spec because at least one of its Stories is queued, in progress, or closed. The factory's comment names those Stories. Neither requesting a Spec nor queuing moves that Parent forward, and the Parent keeps its current Spec. A person finishes or closes each named Story. The Parent closes when every Story closes, as the Parent entry says.
_Avoid_: stuck, failed

**Parked**:
The mark on an issue that a usage limit paused. The issue keeps its stage, and the factory skips it until the limit resets. The implementer's run parks an issue when it hits a usage limit, and `clearWaiting` in `shared/issue.ts` clears the mark.
_Avoid_: waiting (reserve for an issue with a Blocker that isn't cleared), paused

**Door**:
A label on a pull request that says how hard the change is to reverse after release. A one-way door changes a repository's published surface or touches a human-review path. It goes to a person, and is never fixed automatically.
_Avoid_: risk level, severity

**Published surface**:
What a user of the factory writes, runs, or loads from a release: the fields and callbacks of a Repository config, the location of its file, the `software-factory` command and each Job's declared interface, the Test support, the package manifest, the role prompts, and the Skills. A user is an Adopter or a person who loads the Skills locally. Adding, removing, or changing any of it is a one-way Door. A change that no user can see isn't part of it. A one-way change isn't always a breaking change: only a removal, a rename, or an incompatible change is breaking.
_Avoid_: public API, contract (reserve it for the contract entry point and the Role contract), user surface

**Test support**:
What the Factory base publishes so that an adopting repository can test its Repository config by running Flows without GitHub or a model. It covers only behavior that depends on the Repository config. What the base uses only to test itself isn't part of it.
_Avoid_: test harness, test utilities, mocks

**Trust ladder**:
The ordered Rungs that a Slice climbs as people step back from execution. The Factory base defines the Rungs, and a Repository config can hold a Slice lower than the base allows, never higher.
_Avoid_: autonomy level, maturity model

**Slice**:
The unit that earns trust: one decision type, one Door, and one path tier. The decision types are merge approval, whether a review finding is fixed automatically, and Door classification. The Factory role that makes the decision isn't part of a Slice.
_Avoid_: scope (reserve it for Spec scope), segment

**Rung**:
One level of the Trust ladder for a Slice, defined by who makes the decision and who can overrule it. There are four: a person decides; shadow, where the factory records the verdict it would give while a person decides; the factory decides and a person audits; and the factory decides with no audit.
_Avoid_: level, tier (reserve it for the Repository config's path tiers), stage

**Shadow verdict**:
The decision that the factory records for a Slice at the shadow Rung while a person decides. It holds the Slice, the head SHA it judged, the verdict value, a timestamp, and a link to the review. It holds values and links, never review content. The factory hides it from the person until they act, and a deterministic job compares it with the person's decision after the pull request closes. A pull request that touches several path tiers is recorded against the strictest tier.
_Avoid_: prediction, dry run

**Evidence**:
A recorded result from an independent source that supports promoting a Slice. A source is independent when no agent in the factory wrote its inputs or can change them in the same change. Agreement between the reviewer and the implementer is never Evidence. Each entry names the Slice, the source, the result, and a link to the source.
_Avoid_: proof, signal, metric

**Demotion marker**:
A comment that a deterministic job writes on the originating pull request when a trigger fires against a Slice at the factory-decides Rungs. It names the Slice, the trigger, and a link to the signal. While it is live, the Slice counts as shadow, and the lower of the marker and the Repository config entry applies. Only a person's promotion pull request raises the Slice above it.
_Avoid_: strike, penalty

**Clean revert**:
A revert pull request whose net diff is the exact inverse of the original pull request's diff and contains no other change. Any conflict resolution, extra commit, or additional reverted pull request makes it not clean. A two-way change is cheap to reverse only if its revert is clean.
_Avoid_: easy revert, fast revert

**Flow**:
One ordered run of the factory for one purpose: spec, implement, review, address, closeout, or retrospective. A Flow is a sequence of Jobs, and its Slots mark where a Repository config may add Jobs.
_Avoid_: pipeline, workflow (reserve it for a GitHub Actions workflow file and its workflow steps, defined under Agent step)

**Job**:
One unit of a Flow. It has a name, a declared interface (its entry in the Job manifest), and a run behavior. The Factory base and a Repository config both supply Jobs. A Job carries the credential boundary, and the Steps inside it never cross that boundary. A Job isn't a workflow step (see Agent step).
_Avoid_: step (reserve it for an action inside a Job), stage, task, plugin

**Slot**:
A named extension point at a fixed position in a Flow. The Factory base defines each Slot and fixes the one credential class and the maximum permissions of the Jobs in it. A Job's declared credential must equal its Slot's, so a Slot never mixes model and non-model Jobs. A Repository config registers its own Jobs for a Slot.
_Avoid_: hook, extension point

**Agent step**:
A workflow step, which is one line in a GitHub Actions workflow file, that runs a Job whose manifest credential is `agent`. It is the only workflow step where a model runs and the only one that holds the model credential.
_Avoid_: model step, AI step

**Step**:
One named action in TypeScript that does one thing. A step is deterministic or agentic, and only an agentic step gets the model runner. It isn't a workflow step, which is what the Agent step is. A step lives inside a Job and never replaces one, because the Job carries the credential boundary.
_Avoid_: stage, task, action

**Step group**:
An ordered set of loosely coupled Steps that a Job runs, where each Step takes the output of the one before it. When a Step throws, the Step group's error names that Step. It isn't a Stage, which is an issue's lifecycle position.
_Avoid_: stage, pipeline

**Deterministic job**:
A Job that holds no model credential. It is the counterpart of an Agent step. It is safe to run again, so a second run against the same state changes nothing.
_Avoid_: script, plain job

### Issue relationships

**Dependency**:
A link that says one issue can't start until another issue is done. It is the Tracker's native "blocked by" link, whether the factory or a person adds it, in this repository's project or another one.
_Avoid_: blocked (reserve for the Blocked stage), prerequisite, relates to

**Blocker**:
The issue that a Dependency waits on. Any issue can be a Blocker, including a Parent, an issue that the factory doesn't track, or an issue in another repository. A Blocker is cleared only when it closes as completed. Its stage doesn't matter. Each Tracker says what completed means: on GitHub it is the "completed" close reason, and on Jira it is a done status with a resolution that the Repository config counts as completed.
_Avoid_: blocking issue, prerequisite

**Broken dependency**:
A Dependency whose Blocker closed as not planned or as a duplicate, so the work it promised never happened. A Dependency on a Blocker that the factory can't read, such as an issue in a repository that the factory's token can't see, counts as broken too. A person decides what the waiting issue needs next.
_Avoid_: cleared, resolved

**Waiting**:
The condition of an issue that has a Blocker that isn't cleared, either its own or one that belongs to its Parent. It changes no stage. The Tracker's own blocked marker shows it. It isn't the mark of a Parked issue.
_Avoid_: blocked (reserve for the Blocked stage), pending, parked

**Parent**:
An issue whose body is a Spec from which `specApply` opened at least one Story. An issue whose Spec has no Stories isn't a Parent, and it is implemented directly. The work lives in the Stories, so no one ever implements a Parent directly. A Parent is done when every Story is closed, whatever the reason. Only an issue whose body is a Spec is a Parent. A sub-issue that isn't a Story, such as one that a person added, doesn't make an issue a Parent. A Parent doesn't set the order of its Stories. Only a Dependency does.
_Avoid_: epic (a Jira Issue type, not a factory Parent), umbrella, tracking issue

**Story**:
A direct sub-issue that `specApply` opened from the Spec in an issue's body and that carries the Story marker. It holds one user story from that Spec and that story's acceptance criteria. That Spec holds only the sections that all its Stories share. Only one level counts, so a sub-issue of a Story is never a Story. The factory ignores every other sub-issue link. A Spec that has no Stories is implemented directly.
_Avoid_: child, task, sub-task, Jira Story (a Jira Issue type, not a factory Story)

**Story marker**:
A fixed mark that `specApply` puts on each Story that it opens. The Tracker stores it outside the body, where a person editing the body can't remove it. The factory tells a Story from any other sub-issue only by this mark, so a sub-issue that a person adds never counts as a Story.
_Avoid_: story label, story tag

### Retrospectives

**Retrospective**:
A look back at how the factory handled one issue, after the factory's work on it ends. It names its Keeps and Improvements. It judges how the factory worked, not the code that the factory built.
_Avoid_: retro, post-mortem, lessons learned

**Keep**:
A finding from a Retrospective about something that the factory did well and should go on doing. It is a record, not work, so it never becomes an issue.
_Avoid_: strength (reserve for the strength mark, which rates a Candidate), success

**Improvement**:
A finding from a Retrospective about something in the Factory base or a Repository config that should work differently. It becomes a Candidate, and a person decides whether to ask for a Spec. The factory never queues an Improvement on its own. It carries the retro mark.
_Avoid_: change, action item, lesson

**Grade**:
A Retrospective's judgment of one part of the factory's work on one issue, as known when the issue closed. Its value is `good`, `mixed`, `poor`, or `not graded`. It informs a person. It has no target, blocks nothing, and is never Evidence.
_Avoid_: score, rating, Delivery metric (a number over a period)

**Run record**:
The numbers that one Agent step run leaves behind: what it used, against which limits, and why it stopped. It never holds what the agent read or wrote.
_Avoid_: telemetry, transcript, run log, metrics
