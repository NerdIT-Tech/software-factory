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
npm test
```

## Status

The factory's workflows in `.github/workflows/factory-*.yml` still run from this repository's checkout. They become reusable workflows in a later release. Until then, adopting repositories keep their own copies.
