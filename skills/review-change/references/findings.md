# The shape of a finding

## Standards finding

- `file` and `line`: the line number in the new version of the file, as the
  `+` side of a diff hunk header counts it. Never a line number in the diff
  file itself.
- `severity`: `must`, `should`, or `nit`, from [the Standards
  axis](standards.md).
- `body`: one or two sentences that state the problem and the fix.
- `rule`: the standard or the smell that the finding rests on.

## Spec finding

- `kind`: `missing`, `scope-creep`, or `wrong`, from [the Spec axis](spec.md).
- `body`: the problem, with the quoted Spec or diff line.
- `file` and `line`: only when the finding belongs to one line.

## Wording

Use "must" for a requirement and "should" for a recommendation. Order the
findings on each axis from most to least severe.

## The default report

When your caller asks for no other form, write Markdown with these sections:

1. **Summary**: at most three sentences. Lead with the conclusion.
2. **Door**: one-way or two-way, with the reason.
3. **Standards**: one bullet for each finding.
4. **Spec**: one bullet for each finding, or "No Spec" when there is none.
