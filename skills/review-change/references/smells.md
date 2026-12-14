# The smell baseline

Each smell reads what it is, then how to fix it. Name the smell as the rule
when you report one.

- **Mysterious Name**: a function, variable, or type whose name doesn't say
  what it does or holds. Rename it. If no honest name comes, the design is
  murky.
- **Duplicated Code**: the same logic appears in more than one hunk or file.
  Extract it and call it from both places.
- **Feature Envy**: a method that reaches into another type's data more than
  its own. Move the method onto the data it uses.
- **Data Clumps**: the same few fields or parameters travel together. Bundle
  them into one type.
- **Primitive Obsession**: a primitive or string stands in for a domain
  concept. Give the concept its own small type.
- **Repeated Switches**: the same `switch` or `if` cascade on one type recurs.
  Replace it with one shared map or with polymorphism.
- **Shotgun Surgery**: one logical change forces scattered edits across many
  files. Gather what changes together into one module.
- **Divergent Change**: one file changes for several unrelated reasons. Split
  it so that each module changes for one reason.
- **Speculative Generality**: abstraction, parameters, or hooks for needs the
  Spec doesn't have. Delete them.
- **Message Chains**: long `a.b().c().d()` navigation that the caller shouldn't
  depend on. Hide the walk behind one method.
- **Middle Man**: a type or function that mostly delegates onward. Remove it
  and call the real target.
- **Refused Bequest**: an implementation that ignores most of what it inherits.
  Use composition.
