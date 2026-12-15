# ts-async-and-errors rules

### R35 Handle JavaScript errors
Throw `Error` objects or subclasses, never strings or plain objects, so stack traces survive. Reject promises with an `Error` too. Under `strict`, the caught value is `unknown` (`useUnknownInCatchVariables`), so narrow it:

```ts
try {
  await save(order);
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  throw new Error(`Could not save order ${order.id}: ${message}`, { cause: err });
}
```

Handle an error at the layer that can do something about it; elsewhere add context and rethrow. Never leave a `catch` empty. Define an error subclass when callers need to branch on the kind of failure.

### R36 Prefer promises over callbacks
Use `async` and `await`. Wrap callback APIs once (Node's `util.promisify`, or a small `new Promise` wrapper) and call the wrapper everywhere. The reason is composition and error propagation through `try/catch`, not speed: promises do not make code faster, and callbacks are not inherently synchronous.

- Await or return every promise. Detach on purpose with `void`.
- Independent work runs together: `await Promise.all([a(), b()])`; use `Promise.allSettled` when partial failure is acceptable.
- Do not pass an `async` callback to `forEach`; it will not be awaited. Use `for...of` with `await` for ordered work, or `Promise.all(items.map(...))` for parallel work.

### R29 Use iterators and generators
For data that arrives over time or in pages, expose a generator so the producer and consumer stay decoupled, work is lazy, and the caller can stop early:

```ts
async function* pages<T>(fetchPage: (cursor?: string) => Promise<{ items: T[]; next?: string }>) {
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    yield* page.items;
    cursor = page.next;
  } while (cursor);
}

for await (const item of pages(loadUsers)) {
  if (item.isDisabled) break;
}
```
