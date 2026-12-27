---
id: R-FACTORY-009
applies_to: ["testing.ts", "test/fake-host.ts", "test/harness.ts", "features/**", ".factory/published-surface.ts"]
status: accepted
---

# The types of `testing.ts` define the Test support, and feature files describe it

MUST: Define the Test support by the exported types of `testing.ts`. A member that only the base's own tests use stays out of those types.
MUST: Publish a member only when an Adopter needs it to test behavior that depends on the Repository config.
MUST: Publish a reply builder for each Factory role that a Flow runs, and keep the raw format of a role's reply internal.
MUST: Describe each published behavior in a Cucumber feature file in `features/`, from the Adopter's point of view.
MUST: Run the steps through the job runner that the `software-factory` command uses, in-process and against the fake host.
MUST: Import from the base in step definitions only through `contract.ts` and `testing.ts`, and keep step definitions outside `features/`.
MUST: Count a change to the exported types of `testing.ts`, or any edit under `features/`, as a change to the Published surface, which R-FACTORY-002 makes one-way through a door rule.
MUST NOT: Put anything except feature files in `features/`.
MUST NOT: Write a unit or integration test in Cucumber. Those tests use `node:test`.

Exception: the rules about `features/` and step definitions bind from the change that adds the first feature file, which [Define the published test support with behavior tests](https://github.com/NerdIT-Tech/software-factory/issues/300) tracks. Until then, a change to how a published member behaves that keeps its types the same isn't one-way through a door rule.

## Why

`testing.ts` exported the whole `FakeHost` class, so an Adopter could depend on a switch that the factory added for its own tests. Nothing said which members were safe to use, and no door rule could tell a change that an Adopter sees from one that they don't.

- **A type is the definition, not a test.** The door rule compares declared types and never runs code from a pull request, so it can't work out what a test uses. A type also shows an Adopter in their editor exactly what is published.
- **Feature files cover what a type can't.** A Flow can behave differently while its types stay the same. An incompatible change then fails a scenario, and the fix edits a feature file, which sends the change to a person. The cost is that a typo fix in a feature file is one-way too, as it is for a role prompt.
- **Reply builders hide the reply formats.** A test answers as the model would. With raw replies, a change to a role's output format breaks an Adopter's tests, while the base repairs its own step definitions and no door rule notices.
- **Cucumber covers one layer.** A feature file separates what an Adopter can rely on from how the base checks it, so an agent can read or change one without the other. The other layers have no such reader, so a second format there only adds work.
- **Steps run in-process.** The command always builds the real GitHub host. Starting it as a process would need stand-in programs for GitHub and the model, and Adopters would have to rewrite their tests. The shared job runner covers the same job logic, and `test/cli.test.ts` covers starting the command.

## Verify

    npm run typecheck
    npm test
    find features -type f ! -name '*.feature' 2>/dev/null | grep . && echo "FAIL: features/ holds something other than a feature file"
