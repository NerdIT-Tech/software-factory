# ts-functions-and-flow rules

### R13 Avoid heavy nesting
Return early on the failure cases so the main path is not indented:

```ts
function priceOf(order: Order): number {
  if (!order.items.length) return 0;
  if (order.isVoid) return 0;
  return order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}
```

If you are on a third nesting level or a loop variable called `k`, extract a named function.

### R14 Avoid long functions
The source's 5 to 10 line target is a heuristic. The test is: one job, one level of abstraction. Extract a block when it deserves a name; do not extract pass-through wrappers that only hide the flow.

### R15 Reduce function parameters
One or two parameters is ideal, three is tolerable, more means an options object:

```ts
interface CreateUserOptions { name: string; email: string; role?: Role; sendInvite?: boolean }
function createUser({ name, email, role = 'viewer', sendInvite = true }: CreateUserOptions) {}
```

### R16 Do not use flags as function parameters
A boolean parameter means the function has two jobs. Split it:

```ts
// before: render(page, true)
renderCompact(page);
renderFull(page);
```

### R18 Loop choice (contested)
The source says a `for` loop is fastest (R18) and also says to prefer array methods (R19). Resolve it this way: default to array methods for readability. Use `for` or `for...of` when you need `break` or early `return`, when awaiting in order, or when a profiler shows a hot path. Measure before swapping a readable loop for a faster one. Note that `forEach` does not await an async callback; use `for...of` with `await` or `Promise.all` with `map`.

### R19 Prefer array methods
Use `map`, `filter`, `find`, `some`, `every`, and `reduce` instead of loops that push into an outer array. Do not mutate inside the callback. If a `reduce` takes more than a glance to read, use `map` and `filter` or a named helper.

### R22 Use parameter defaults
`function retry(times = 3)`, not `times = times || 3` (which also overrides a deliberate `0`). For null or undefined fallbacks in expressions use `??`, not `||`.

### R23 Use spread and destructuring
Copy-with-change via spread (`{ ...user, role: 'admin' }`), unpack in the signature, and gather rest arguments with `...rest`. Spread copies are shallow; nested objects are still shared.

### R25 End the switches with defaults
For a closed union, make the default prove exhaustiveness so a new variant fails to compile:

```ts
function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${String(value)}`);
}
switch (shape.kind) {
  case 'circle': return Math.PI * shape.radius ** 2;
  case 'square': return shape.side ** 2;
  default: return assertNever(shape);
}
```

For open input (arbitrary strings, external values), use a real fallback in `default`.

### R30 Prefer pure functions
Same inputs, same output, nothing else touched. Push I/O (network, disk, clock, randomness) to the edges and pass the values in, so the core is trivial to test.

### R31 Prefer immutability
Use `readonly` properties, `ReadonlyArray<T>` or `readonly T[]`, `Readonly<T>`, and `as const`. Return new values instead of editing arguments. `const` prevents rebinding, not mutation.

### R32 Avoid side effects
You need some; centralize them. Keep effects in a thin outer layer, name effectful functions with verbs that say so (`saveOrder`), and avoid mutable module-level state shared between functions.

### R34 Avoid conditionals (contested)
The aim is one job per function, not zero `if` statements. Guard clauses are fine. When behavior varies by kind, prefer a discriminated union with an exhaustive `switch` (R25) or a lookup table; use polymorphism when new variants are expected to arrive and each carries its own behavior.
