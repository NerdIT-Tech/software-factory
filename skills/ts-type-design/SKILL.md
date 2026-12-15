---
name: ts-type-design
description: "Design and tighten TypeScript types, remove any, replace string types with literal unions, use utility types such as Partial, Pick, Omit, Readonly and Record, and validate untrusted data at runtime boundaries with a schema library. Use whenever the user is typing an API response, JSON, env vars, or form input, or asks to 'fix the types', 'get rid of any', 'make this type safe', or wants to silence a type error with a cast."
---

# ts-type-design

One job: make illegal states hard to express, and make sure data from outside is checked before it is trusted.

## Inputs

- Working (this task): the code or module whose types are changing, plus any external data shape (API sample, schema, env list).
- Reference (every run): [the rules](references/rules.md).

## Process

1. Find the boundaries first: HTTP, `JSON.parse`, env vars, storage, DOM reads, user input (R20).
2. Remove `any` from the inside out (R04), then tighten strings (R05), then derive types (R07).
3. Report what you could not tighten and why.

## Rules

Read [the rules](references/rules.md) before you apply them. Cite each rule by its ID.

## Output

The edited types, plus a short list: boundaries now validated, `any` left in place (with reason), casts left in place (with reason).

## Check

Search the diff for `any`, `as `, and `JSON.parse`. Each remaining hit should have an explanation next to it.
