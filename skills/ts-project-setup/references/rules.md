# ts-project-setup rules

### R01 Follow conventions
Put the team's conventions in config so tools enforce them: ESLint with typescript-eslint, plus a formatter (Prettier or Biome). Start from a published ruleset rather than inventing rules; the source suggests the Airbnb guide as a base, and the team adapts it. A convention that is not enforced by a tool will drift.

### R02 Testing
New features and modules ship with tests. Use a maintained runner with TypeScript support (Vitest or Jest). Test behavior through the public surface, not private helpers.

### R03 Strict configuration
Enable `strict`, plus the three extra flags from the source:

```json
{
  "compilerOptions": {
    "strict": true,
    "noImplicitReturns": true,
    "noUnusedLocals": true,
    "forceConsistentCasingInFileNames": true
  }
}
```

`strict` is an umbrella for at least eight flags, not only the three that the source adds, and newer TypeScript versions add more (for example `strictBuiltinIteratorReturn`). It includes: `noImplicitAny`, `noImplicitThis`, `alwaysStrict`, `strictNullChecks`, `strictFunctionTypes`, `strictBindCallApply`, `strictPropertyInitialization`, and `useUnknownInCatchVariables`. For a legacy codebase, turn these on individually instead and tighten over time.

Beyond the source, worth proposing separately because each one creates new errors: `noUncheckedIndexedAccess` (array and record reads become possibly `undefined`) and `noImplicitOverride`.

### R44 Organize and remove unused imports
The source names TSLint rules; TSLint is deprecated, so use the current equivalents: `noUnusedLocals` (the compiler flags unused imports), `@typescript-eslint/no-unused-vars`, and import ordering from the formatter or an ESLint import-order rule. `@typescript-eslint/consistent-type-imports` keeps type-only imports explicit. Wire these into a pre-commit or CI step so nobody sorts imports by hand.
