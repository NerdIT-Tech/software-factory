# Precedence and departures

## Precedence

1. The project's own tsconfig, lint, and formatter settings win over any rule here (R01).
2. Rules marked contested or adapted in the ledger are defaults, not mandates. When you overrule one, say so and give the reason in one sentence.
3. When two rules conflict, follow the one a tool can enforce.

## Where this pack departs from its source

The source is a general JavaScript and TypeScript guideline with a browser-performance slant. It cites TSLint (deprecated in favor of typescript-eslint), repeats a few micro-performance claims (fastest loop, raw JS is faster), and in two places contradicts itself (R18 vs R19, R27 vs R08). The ledger marks each of these instead of following them silently. Overridden rules are the ones where this pack chooses differently from the source; check them before trusting the pack on a team that follows the source literally.
