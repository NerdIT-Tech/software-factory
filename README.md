# software-factory

The Factory base for NerdIT-Tech's software factory. The factory runs Claude agents through GitHub Actions to write Specs, implement them, and review and fix pull requests. A person decides what to build and merges every pull request.

This repository holds what every repository that runs the factory shares. Each adopting repository keeps only its own Repository config in `.factory/`. See [`GLOSSARY.md`](GLOSSARY.md) for the terms and [`docs/adrs/`](docs/adrs/) for the rules.

## Install

Pin the base to a release tag in the adopting repository's `.factory/package.json`:

```json
{
  "private": true,
  "type": "module",
  "dependencies": {
    "@nerdit-tech/software-factory": "github:NerdIT-Tech/software-factory#v0.1.0"
  }
}
```

Then write `.factory/config.ts`, which exports a `config` of type `RepoConfig`:

```ts
import type { RepoConfig } from "@nerdit-tech/software-factory/contract";
```

Run a job with `npx software-factory <job>` from the adopting repository's root.

The package needs Node `^22.13.0 || >=24`. The jobs need GitHub CLI (`gh`) v2.94.0 or later, the first release that reads and sets an issue's Issue type.

## Load the roles' Skills locally

The factory's roles load their Skills from this repository's marketplace file, `.claude-plugin/marketplace.json`, which pins each third-party Skill to a commit (R-FACTORY-006). To work from the same Skills as the roles, add the marketplace at the release tag that the adopting repository pins, and install its plugins:

```sh
claude plugin marketplace add "https://github.com/NerdIT-Tech/software-factory.git#v0.1.0"
claude plugin install software-factory@software-factory
claude plugin install mattpocock-skills@software-factory
```

If you installed `mattpocock-skills` from another marketplace, uninstall that copy first, so that a Skill name resolves to one pinned version. When the adopting repository bumps its tag, remove the marketplace and add it again at the new tag.

## Develop

```sh
npm ci
npm run lint
npm run typecheck
npm run dead-code
npm test
```

Every command needs Node `^22.13.0 || >=24`, which is the range in `package.json`: 22.13 or later in version 22, or 24 or later. CI tests Node 22.

`npm run dead-code` runs [knip](https://knip.dev), which fails on an unused file, export, exported type, or dependency. An export that only its own file uses is a finding, and an export that a test imports isn't. `knip.jsonc` lists the exceptions and the reason for each one, and knip also skips what `.gitignore` lists. To fix a finding, remove the `export` keyword or delete the code. Don't add an exception for code that nothing uses.

These commands measure the tests. Each one prints its result and fails below its floor:

| Command | Measures | Floor | Where the floor is set |
| --- | --- | --- | --- |
| `npm run coverage` | The lines and branches that the tests run | 95% of lines and 90% of branches | `c8` in `package.json` |
| `npm run mutation` | How many of the faults that [Stryker](https://stryker-mutator.io/) adds to the policy modules make a test fail | A 65% mutation score | `thresholds.break` in `stryker.config.mjs` |

`npm run coverage` leaves out `test/cli.test.ts`. That test spawns the CLI, which loads a second transform of each file. If the report merged both transforms, it would show less coverage than the tests reach. The report counts only the files that a test loads.

A policy module is a file whose functions make a decision that the factory depends on, such as whether to push a fix. `policy-modules.json` lists the policy modules, and Stryker reads the list from there.

`npm run mutation` takes a few minutes. Both commands write an HTML report under `node_modules/.cache/`, in `coverage/` and `mutation/`.

### Required checks

A pull request merges only after these three jobs of the `ci` workflow pass:

| Required check | Commands | What triggers the commands on a pull request |
| --- | --- | --- |
| `Typecheck and test` | `npm run lint`, `npm run typecheck`, `npm run dead-code`, `npm run test`, and `npm run coverage` | Every pull request |
| `Mutation score` | `npm run mutation` | A change to a policy module, to `policy-modules.json`, or to `stryker.config.mjs` |
| `Skill pins` | `npm run pins`, which fetches each third-party Skill and compares it with its stored content hash | A change to `.claude-plugin/marketplace.json` |

Every job reports a result on every pull request. When nothing triggers `Mutation score` or `Skill pins`, the job passes, and its log says that the gate was skipped and why. A deleted or renamed file counts as a change. If Git can't list the changed files, the job fails. On a push to `main`, every command runs, whatever changed.

`scripts/run-gate.ts` decides whether to run a gate. The ruleset on `main` requires the jobs by name, so an administrator must change the ruleset when a job's name changes.

## Status

The factory's workflows in `.github/workflows/factory-*.yml` still run from this repository's checkout. They become reusable workflows in a later release. Until then, adopting repositories keep their own copies.
