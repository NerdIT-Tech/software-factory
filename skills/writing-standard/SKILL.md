---
name: writing-standard
description: Write prose in the Google developer documentation style. Use for every sentence that a person reads, such as replies, commit messages, pull request bodies, issues, Specs, review findings, code comments, docs, and ADRs.
---

# writing-standard: write prose in the Google developer documentation style

One job: make each sentence that you write follow the Google developer
documentation style, so that the factory's output reads the same whoever wrote
it.

## Inputs

- Reference: [references/rules.md](references/rules.md), the rules that apply
  to every sentence.
- Reference: [references/forms.md](references/forms.md), the shape of each kind
  of output, such as a commit message or a code comment.
- Do NOT load: the full Google style guide. The rules here are the part that
  this factory enforces.

## Process

1. Read `references/rules.md` before you write.
2. Before you write a commit message, a pull request body, a review finding, a
   code comment, or an ADR, read its section in `references/forms.md`.
3. Write the text.
4. Run the check below on what you wrote, and fix each sentence that fails.

## Outputs

The text that you were asked to write. This Skill writes no file of its own.

## Check

Reread each sentence that you wrote against the checklist at the end of
`references/rules.md`. The text passes when no sentence breaks a rule there.
