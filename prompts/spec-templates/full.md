### Problem statement

The problem, from the point of view of the person who has it: a user or a
maintainer.

### Solution

The solution, from the same point of view.

### User stories

A numbered list that covers every behavior of the change. Each story has this
form: "As an <actor>, I want <feature>, so that <benefit>."

### Implementation decisions

Only the decisions that define or limit the scope of the change:

- Changes to what users of the repository depend on.
- Contracts between components or between parts of the system.
- Architectural or operational decisions that change how the work fits into
  the rest of the system.

Cite a recorded decision only when it decides the item. Leave everything else,
such as function shapes, internal names, and tuning values, to the implementer.

### Testing decisions

- What makes a good test here: it checks external behavior through a public
  interface, and it doesn't check implementation details.
- The seams under test.
- Prior art: the existing tests that the new tests should resemble.

### Files

A bullet list of the repository paths that the change will probably touch. Use
one path per bullet. List a path only when you expect to change it. The scope
check reads this section.

### Depends on (optional)

A bullet list of the repository paths that the change reads but doesn't change,
one path per bullet. The scope check ignores this section, and the implementer
doesn't change these paths. Leave the section out when there are none.

### Acceptance criteria

A checklist of observable results. Rules:

- Write each item so that a reviewer can verify it without asking you.
- For a bug, the first item is a failing test that reproduces the bug.
- End with these items, exactly and in this order, with `<scope>` replaced by
  the spec's one scope:

{{FINAL_CRITERIA}}

### Out of scope

What the change must not do. Include any breaking change: agents never ship
one, so a spec that needs one must say that the work stops there. In this
repository, a breaking change is:

{{BREAKING}}

### Further notes (optional)

Anything else the implementer needs that no other section holds, such as a fact
you couldn't check.
