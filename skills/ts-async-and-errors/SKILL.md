---
name: ts-async-and-errors
description: "Write correct TypeScript async code and error handling, covering async/await over callbacks, Promise.all for independent work, no floating promises, throwing Error objects, narrowing unknown in catch, error causes, and generators or async iterators for streams and pagination. Use whenever the user mentions promises, async, await, callbacks, try/catch, error handling, retries, streaming, or pagination."
---

# ts-async-and-errors

One job: make failures visible and concurrency intentional.

## Inputs

- Working (this task): the async or error-handling code under change, and who calls it.
- Reference (every run): [the rules](references/rules.md). R36 keeps the source's advice but not its speed claim.

## Process

1. Find every promise: is it awaited, returned, or deliberately detached (R36)?
2. Find every `catch`: does it handle, rethrow with context, or swallow (R35)?
3. Find data that arrives in pieces; consider a generator (R29).
4. Turn on `@typescript-eslint/no-floating-promises` and `no-misused-promises` where available; they catch most mistakes here automatically.

## Rules

Read [the rules](references/rules.md) before you apply them. Cite each rule by its ID.

## Output

The edited code, plus a list of any promise left detached and any `catch` that swallows, each with the reason.

## Check

Pick one failure path (network error, bad input) and trace it by hand from the throw to where it is finally handled. If you cannot, the error handling is not done.
