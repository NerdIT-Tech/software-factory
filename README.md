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

## Develop

```sh
npm ci
npm run typecheck
npm test
```

## Status

The factory's workflows in `.github/workflows/factory-*.yml` still run from this repository's checkout. They become reusable workflows in a later release. Until then, adopting repositories keep their own copies.
