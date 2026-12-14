# The Standards axis

Does the change follow this repository's documented standards?

1. Read the repository's standards in the trusted base branch. Skip anything
   that a tool already enforces, such as formatting and lint rules.
2. Report each place where the change breaks a documented standard. Cite the
   file and the rule, for example `AGENTS.md` or a rule `id` such as
   `R-FACTORY-003`.
3. Check [the smell baseline](smells.md). A smell is always a judgment call,
   and a documented standard overrides it. If a standard endorses what a smell
   would flag, don't report the smell.

## Severity

- `must`: the change breaks a documented standard.
- `should`: a smell that makes the code harder to change.
- `nit`: a small preference.

Give a smell the severity `should` or `nit`, never `must`.
