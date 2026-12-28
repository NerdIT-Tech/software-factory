# AGENTS.md

The Factory base: the software factory's jobs, shared code, prompts, and tests, published as `@nerdit-tech/software-factory` and installed by other repositories as a git dependency pinned to a release tag.

## Layout

- `contract.ts`, `testing.ts` — the two public entry points. A Repository config imports from the base only through them.
- `run.ts`, `cli.ts`, `bin/software-factory.mjs` — the `software-factory <job>` command.
- `spec/`, `implement/`, `pr-review/`, `address-review/`, `closeout/`, `retrospective/`, `setup/` — one directory per job group.
- `shared/` — code that the jobs share. Door labels live only in `shared/labels.ts` (R-FACTORY-002).
- `prompts/<role>.md` — the Factory role prompts. `prompts/spec-templates/` holds the Spec templates.
- `.factory/` — this repository's own Repository config.
- `.devcontainer/` — the development container: Node 22, the GitHub CLI, and Claude Code. It runs `npm ci` on create.
- `docs/adrs/` — binding rules (`R-FACTORY-*`). `GLOSSARY.md` defines the terms.

## Rules that differ from defaults

- Code, prompts, and tests outside `.factory/` never name the owner or an adopting repository (R-FACTORY-001). `test/repo-agnostic.test.ts` enforces it.
- Conventional Commits required. Versions and changelogs are release-please output: never edit `CHANGELOG.md`, `.release-please-manifest.json`, or the `version` in `package.json` by hand.
- A factory change lands here, never in an adopting repository.

## Verify locally

```sh
npm ci
npm run lint
npm run typecheck
npm run dead-code
npm test
```

Every command needs Node `^22.13.0 || >=24`, which is the range in `package.json`: 22.13 or later in version 22, or 24 or later. After you change `.claude-plugin/marketplace.json`, also run `npm run pins`, which needs the network.

## Writing standard

Write all agent output, including replies, commit messages, pull request bodies, issues, Specs, review findings, code comments, docs, and ADRs, in the [Google developer documentation style](https://developers.google.com/style).

## ADRs

Before you change or review files, read each ADR in `docs/adrs/` whose `applies_to` glob matches a changed path and whose `status` binds, and follow its MUST and MUST NOT rules. Every status binds except `proposed`, `superseded`, and `deprecated`. A `proposed` ADR is context when a Spec names it, never a rule to enforce. Report a finding only on a line that the change touched. Cite the rule `id` (for example, `R-FACTORY-002`) in every finding, commit, or pull request that a rule decides. `R-FACTORY-007` sets the ADR process.
