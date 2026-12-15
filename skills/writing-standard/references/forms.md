# The shape of each kind of output

Each section adds to [the rules for every sentence](rules.md). It doesn't
replace them.

## Commit message

- Use a Conventional Commit subject: `<type>(<scope>): <summary>`.
- Write the summary in the imperative mood and in lowercase, with no period at
  the end. Keep it under 72 characters.
- In the body, say why the change was made and what it changes for a reader.
  Don't list the files; the diff shows them.
- Cite each rule `id` that decides the change, for example `(R-FACTORY-003)`.

## Pull request body

- Start with one or two sentences that say what the change does and why.
- List the choices that the Spec left open and how you made each one.
- List each acceptance criterion that you didn't deliver, and say why.
- Don't describe work that isn't in the diff.

## Review finding

- Name the file and the line.
- State the problem in one sentence, as a fact about the code.
- Say what goes wrong and when: the input or state, and the wrong result.
- Cite the rule or the standard that the code breaks.

## Code comment

- Say why the code does what it does, or what a reader can't see from the
  code. Don't restate the code.
- Write a full sentence that ends with a period.
- Don't refer to the change, the review, or the history: a comment describes the
  code as it is.

## ADR

- Write each rule as one line that starts with `MUST:`, `MUST NOT:`, or
  `SHOULD:`.
- In "Why", give the problem and the reason for the choice, not the history of
  the discussion.
- Start the front matter with `id`, `applies_to`, and `status`. Draft with the
  `R-FACTORY-NNN` placeholder id and a `NNNN-` file name.
- End with "Verify", which names the tests that check the rules and the command
  that runs them. Name what the tests don't cover.
- Set `status` to one of these:
  - `proposed`: a draft that doesn't bind. It never merges as `proposed`.
  - `accepted`: binds now. A person's merge of the pull request is the
    acceptance.
  - `superseded`: replaced by a later ADR. Add `superseded_by` with its id.
  - `deprecated`: retired with no replacement. Give the reason in the pull
    request body.
- A replacing ADR says `supersedes` with the old id. The old ADR gains
  `superseded_by` and keeps its `applies_to`.
