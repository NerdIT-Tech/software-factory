### Problem statement

What fails, for whom, and how to reproduce it. Say how the bug was found when
the note says so.

### Solution

The fix, from the user's point of view. Add an implementation decision only
when the note leaves it open and it limits the scope of the fix, such as which
behavior wins when two documented behaviors conflict.

### Testing decisions

- The seam under test: the highest existing one that can observe the bug.
- The test that reproduces the bug, and what it checks.
- Prior art: the existing test that the new test should resemble.

### Files

A bullet list of the repository paths that the fix will probably touch. Use one
path per bullet. List a path only when you expect to change it. The scope check
reads this section.

### Depends on (optional)

A bullet list of the repository paths that the fix reads but doesn't change, one
path per bullet. The scope check ignores this section, and the implementer
doesn't change these paths. Leave the section out when there are none.

### Acceptance criteria

A checklist of observable results. Rules:

- Write each item so that a reviewer can verify it without asking you.
- The first item is a failing test that reproduces the bug.
- End with these items, exactly and in this order, with `<scope>` replaced by
  the spec's one scope:

{{FINAL_CRITERIA}}

### Out of scope (optional)

Include this section only when the fix could plausibly reach past the bug,
such as into a breaking change. Agents never ship a breaking change, so a fix
that needs one must say that the work stops there. In this repository, a
breaking change is:

{{BREAKING}}

### Further notes (optional)

Anything else the implementer needs that no other section holds, such as a fact
you couldn't check.
