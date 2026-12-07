---
id: R-FACTORY-001
applies_to: ["**"]
status: accepted
---

# Three layers: Factory base, Org layer, Repository config

MUST: Keep the code, prompts, tests, and workflows that this package ships free of the owner's name and of any adopting repository's name, components, or domain. Only a Repository config names them. This repository's own `.github/` and `.factory/` are outside this rule.
MUST: Give each adopting repository one Repository config, in its root `.factory/` directory. The config imports from the base only through the `contract.ts` and `testing.ts` entry points.
MUST: Distribute the base as a git dependency that the adopting repository pins to a release tag, for example `github:NerdIT-Tech/software-factory#v0.1.0`. A branch or a commit hash is not a valid pin.
MUST: Let a Repository config add rules and tighten Org layer rules. A Repository config never contradicts or loosens an Org layer rule.
MUST: Run this repository's own factory from its latest release, never from the code in a pull request, so that a pull request can't rewrite the reviewer that judges it.
MUST NOT: Put a factory change in an adopting repository. A change to the base lands here, ships in a release, and reaches adopters when they bump the tag.
SHOULD: Offer the factory's workflows as reusable workflows that an adopting repository calls with a pinned tag.

## Why

Repositories that run the factory had to copy `.sandcastle/` and keep the copies in step. A change to a prompt or a safety rule then reached each repository at a different time, and a fix in one repository never reached the others. Three layers give each concern one owner:

- The **Factory base** (this repository) holds what every repository shares.
- The **Org layer** will hold org-wide rules. It doesn't exist yet, so nothing here depends on it. The "tighten, never contradict" rule applies once it does.
- The **Repository config** holds what one repository decides for itself.

A git tag gives adopters a fixed version to read and a deliberate step to update it. Running this repository from its latest release means the factory reviews its own changes with a version that a person already approved.

This repository's own `.github/` workflows run the factory on itself and don't ship in the package. They may name the owner, for example to call the organization's shared actions (R-FACTORY-003). A reusable workflow that the package ships lives outside `.github/` and stays under the rule.

## Verify

    npm test
