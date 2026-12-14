# Decide the scope

## One scope for each Spec

A Spec targets exactly one scope, which the repository's rules for Specs
define.

- The paths in "Files" must map to one scope.
- List a path that the change only reads under "Depends on", not under
  "Files". The scope check ignores "Depends on".
- If the change spans several scopes, write one Spec for each scope, each
  complete on its own. The first Spec replaces the issue, and each other Spec
  becomes a new issue that links back to it. Put the scope that the rest
  depend on first.

## Blockers

Each extra Spec already waits for the first one. Declare another Dependency
only when a Spec can't merge until the other work merges:

- on a sibling Spec, by its position in the list of Specs, counting from 1;
- on an existing issue, by its number, taken from the related issues or the
  note.

A Spec can't wait for itself, for a position past the last Spec, or for a Spec
that waits for it, directly or through others. The first Spec can't wait for a
sibling. Don't declare a Blocker that the issue's links already show. If a link
shows a Broken dependency, say so in "Further notes".
