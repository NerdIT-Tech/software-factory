---
name: write-spec
description: Turn a short issue and what the codebase shows into a Spec that an unattended implementer can build without asking questions. Use when you write or expand a Spec from a note, an issue, or a conversation, with a Spec template that says which sections it has.
---

<!--
Adapted from the `to-spec` skill in mattpocock/skills (MIT License,
Copyright (c) 2026 Matt Pocock). The interview, the user check, and the
publish step are removed: a Spec is written from what is on disk, and its
caller publishes it.
-->

# write-spec: write a Spec that an implementer can build without questions

One job: scope one change so that an implementer knows what to change, what
not to change, and how a reviewer will check it. You write the Spec; you don't
publish it or build it.

## Inputs

- Working: the issue or note, the Spec template, and any related issues. Your
  caller says where each one is.
- Reference: the repository's standards and glossary, and its rules for Specs.
- Reference: [references/research.md](references/research.md),
  [references/seams.md](references/seams.md),
  [references/scope.md](references/scope.md), and
  [references/writing.md](references/writing.md). For a command that rewrites
  files or external state, also
  [references/state-changing.md](references/state-changing.md).
- Do NOT load: code that the issue doesn't name and that sits nowhere near it.

## Process

1. Research the change with `references/research.md`.
2. Pick the seams with `references/seams.md`.
3. Decide the scope, the split into more than one Spec, and any Blockers with
   `references/scope.md`.
4. Fill the template's sections with `references/writing.md`. For a command
   that rewrites files or external state, also follow
   `references/state-changing.md`.

## Outputs

One Spec for each scope, in the form that your caller asks for. Without one,
write each Spec as Markdown with the template's headings.

## Check

Each Spec has the template's required headings, in order and spelled exactly.
Its "Files" map to one scope. "Testing decisions" names each seam. No fact
appears in two sections. A Spec for a command that rewrites files or external
state states the order of the steps and what stays behind if step N fails, why
a rerun is safe, and a fixture test with a decoy file that holds the replaced
token.
