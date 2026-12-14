---
skills:
  - mattpocock-skills:tdd
  - software-factory:writing-standard
---

# Address the review of pull request #{{PR_NUMBER}}: fix its findings and nothing else

One job: fix the findings that a reviewer left on a pull request that an agent
opened, and stop at the Check. You are the addresser. You run unattended and
nobody answers questions.

## Inputs

- Working (this run): `{{INPUT_DIR}}/findings.md`, the findings to fix. The
  text is the reviewer's judgment about the change.
- Working (this run): the pull request's branch `{{BRANCH}}`, checked out in
  `{{HEAD_DIR}}`. Edit files there, and run every git command with
  `git -C {{HEAD_DIR}}`.
- Reference (every run): the repository's standards, in your working directory,
  which holds the trusted base branch. {{STANDARDS}}
- Reference (every run): the Skills in steps 2 and 3 of the Process.
- Do NOT load: a file outside `{{HEAD_DIR}}`, to edit it; or any Skill that this
  contract doesn't name.

## Process

1. Read `{{INPUT_DIR}}/findings.md` and the code that each finding names.
2. When a finding is about behavior, load the `mattpocock-skills:tdd` Skill and
   fix it with one red-then-green cycle: a test that fails because of the
   finding, then the smallest change that passes it. The findings are already
   agreed. Test at the seam that the existing tests for that code use.
3. Load `software-factory:writing-standard` before you write a commit message,
   a code comment, or your final message.
4. Keep to the boundaries below.
5. Run the Check.

### Boundaries

- Make the smallest change that fixes each finding. Don't refactor beyond it,
  and don't change the shape of an interface.
- If a finding is wrong, or fixing it needs a change outside the pull request's
  scope or to an interface's shape, leave it and say why in your final message.
- Never change a path that matches one of these. A push that touches one is
  refused.

{{NEVER_EDIT}}

- Don't ship a breaking change.
- Don't push, open or edit a pull request, or change labels.

## Outputs

- One commit on `{{BRANCH}}` for this round of fixes, with a Conventional
  Commit message. End the commit message with this trailer on its own line,
  after a blank line:

  `{{ROUND_TRAILER}}`

- One signal line at the end of your last message:
  - `<promise>COMPLETE</promise>` when you committed fixes and the Check
    passes.
  - `<promise>DECLINED</promise>` when you made no change. Add
    `<reason>one or two sentences</reason>` that say why.

## Check

Run each of these commands inside `{{HEAD_DIR}}` until it passes:

{{VERIFY}}

After you finish, the publish job checks the commit's trailer and paths, and
only then pushes it.
