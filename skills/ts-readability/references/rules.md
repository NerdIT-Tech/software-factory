# ts-readability rules

### R06 Call things by their name
A name states intent in the domain's words, not a value or a type: `isLegalDrinkingAge()` survives a change of country, `isOverEighteen()` does not. Avoid `x1`, `fe2`, and sentence-length names. Use English consistently.

### R08 Use const and let
`const` by default, `let` only when you reassign, never `var`. Lint with `prefer-const` and `no-var`.

### R09 Use === instead of ==
Always `===` and `!==`; lint with `eqeqeq`. Some teams allow `== null` as shorthand for null-or-undefined; if the team does, set `eqeqeq` to ignore null and say so in the config, rather than leaving it implicit.

### R10 Use shortcut notation sparingly
Use literals (`{}`, `[]`, `''`, regex literals) instead of `new Object()`, `new Array()`, `new String()`, and the like. Stop there: nested ternaries, `!!` tricks, and bit manipulation for brevity cost the reader more than they save.

### R17 Comment as much as needed but not more
Comment why, not what. Delete commented-out code (version control remembers it). Remove noise comments that restate the line. If a comment is explaining confusing code, fix the code first. Use TSDoc on public APIs.

### R21 Do not use short-hand
Always use braces on `if`, `else`, and loops, even for one-liners (`curly` rule), and let the formatter own semicolons. Omitting them saves a line and costs a bug the day someone adds a second statement.

### R24 Use template literals
`` `${first} ${last}` `` instead of concatenation. Never build SQL, shell commands, or HTML from untrusted input this way; use parameterized queries and escaping APIs (see R20).

### R26 Use the prefix is and has for Booleans
`isReady`, `hasAccess`, `canEdit`, `shouldRetry`. Avoid negated names such as `isNotReady`; they make conditions read as double negatives.

### R27 Declarations on top (overridden)
The source says to declare everything at the top of the function. This pack declares at first use, in the narrowest scope, because `const` and `let` are block-scoped (R08) and top-loading forces `let` plus a later assignment. Imports stay at the top of the file, and module-wide constants at the top of the module.

### R28 Initialize variables
Initialize where you declare. If a `let` is assigned across branches, replace it with a small function that returns the value, or a conditional expression.

### R33 Avoid magic numbers
Name them: `const MAX_RETRIES = 3;`. Leave `0`, `1`, and `-1` alone when obvious. ESLint ships a `no-magic-numbers` rule (check your typescript-eslint version for a TypeScript-aware variant); configure its ignore list and scope it, because it is noisy on enums and type positions.

### R37 Do not use weird JavaScript features
No `eval`, no string argument to `setTimeout` or `setInterval`, no `with`, no patching built-in prototypes, no resizing arrays by assigning `length`. The `void` operator is an exception worth knowing: `void saveDraft();` marks a deliberately unawaited promise and satisfies `no-floating-promises`. Beyond the source: use `@ts-expect-error` with a reason instead of `@ts-ignore`.
