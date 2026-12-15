# A Spec for a state-changing command

A state-changing command rewrites files, or changes external state such as an
issue, a label, or a pull request. A reviewer reports only the lines that a
change touched, so the reviewer finds one failure window for each round. Ask for every
failure window in the Spec, so that the implementer builds against all of them
in the first pull request.

Ask for every failure window that the sample case shows, not only the ones that
the note names. Consider each of these:

- A template or fixture that holds the token that the command replaces.
- A failed external call that leaves partial state.
- Input that breaks the token's format.
- Steps that run in an order that leaves state half-changed.
- A replacement that matches more than the intended place.

Place each requirement in the template's existing sections. Don't add or rename
a heading.

## The step order and what stays behind

In "Implementation decisions", list the steps in order. For each step N, state
what stays behind if step N fails. Put the step that is hardest to undo last.

## Why a rerun is safe

In "Implementation decisions", state why running the command again after a
partial failure is safe, so that a failure never needs a manual cleanup. For
example, each step checks for its own result before it acts.

## The decoy-file fixture

In "Testing decisions", name a fixture test that includes a decoy file. The
decoy holds the token that the command replaces, in a place that the command
must leave alone. State the decoy's path and the token. The test fails when a
replacement reaches too far.

## Acceptance criteria

Write one criterion for each of the three requirements, so that a reviewer can
check it against the diff.

## Sample excerpt

A command that replaces a placeholder id in the files of a branch and then
renames the pull request.

### Implementation decisions

- The command runs in this order: read the next free id, replace the
  placeholder in the files that the branch added, commit, then rename the pull
  request.
  - If the read fails, nothing changes.
  - If the replacement fails, no file stays changed, because the command writes
    each file only after it computes all of them.
  - If the commit fails, the files hold the new id and the pull request keeps
    its old title.
  - If the rename fails, the commit stays and the old title remains.
- A rerun is safe because each step checks for its own result. A file that holds
  no placeholder is skipped, and a title that already holds the id is kept.
- The id has four digits at most. The command stops on a fifth.

### Testing decisions

- The fixture tree holds a decoy, `templates/example.md`, that contains the
  placeholder `NNNN-`. The test checks that the command leaves the decoy
  unchanged.
- A test for each failing step checks the state that the list above states.

### Acceptance criteria

- [ ] The Spec lists the steps in order and states what stays behind when each
      one fails.
- [ ] The Spec states why a rerun is safe.
- [ ] The fixture test includes a decoy file that holds `NNNN-` and passes only
      when the decoy stays unchanged.
