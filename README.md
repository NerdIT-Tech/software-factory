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

The jobs need GitHub CLI (`gh`) v2.94.0 or later, the first release that reads and sets an issue's Issue type.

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

`npm test`, `npm run coverage`, and `npm run mutation` need Node 22 or later.

`npm run dead-code` runs [knip](https://knip.dev), which fails on an unused file, export, exported type, or dependency. An export that only its own file uses is a finding, and an export that a test imports isn't. `knip.jsonc` lists the exceptions and the reason for each one, and knip also skips what `.gitignore` lists. To fix a finding, remove the `export` keyword or delete the code. Don't add an exception for code that nothing uses.

These commands measure the tests. Each one prints its result and fails below its floor, and the `ci` workflow runs both on every pull request:

| Command | Measures | Floor | Where the floor is set |
| --- | --- | --- | --- |
| `npm run coverage` | The lines and branches that the tests run | 95% of lines and 90% of branches | `c8` in `package.json` |
| `npm run mutation` | How many of the faults that [Stryker](https://stryker-mutator.io/) adds to the policy modules make a test fail | A 65% mutation score | `thresholds.break` in `stryker.config.mjs` |

`npm run coverage` leaves out `test/cli.test.ts`. That test spawns the CLI, which loads a second transform of each file. If the report merged both transforms, it would show less coverage than the tests reach. The report counts only the files that a test loads.

A policy module is a file whose functions make a decision that the factory depends on, such as whether to push a fix. `policy-modules.json` lists the policy modules, and Stryker reads the list from there.

`npm run mutation` takes a few minutes. Both commands write an HTML report under `node_modules/.cache/`, in `coverage/` and `mutation/`.

## Status

The factory's workflows in `.github/workflows/factory-*.yml` still run from this repository's checkout. They become reusable workflows in a later release. Until then, adopting repositories keep their own copies.
