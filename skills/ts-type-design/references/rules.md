# ts-type-design rules

### R04 Avoid any, prefer unknown
Do not leave `any` in code you touch. When a value really is unknown, type it `unknown` and narrow before use. Annotate function parameters and return types on exported and boundary functions; let inference type local variables. Where `any` is unavoidable (a legacy typing gap), isolate it at one seam and comment why. Lint with `@typescript-eslint/no-explicit-any`.

### R05 Strings should be safe
If a string takes a fixed set of values, say so in the type:

```ts
type Status = 'draft' | 'published' | 'archived';
const ROLES = ['admin', 'editor', 'viewer'] as const;
type Role = (typeof ROLES)[number];
```

A single `as const` array gives both a runtime list and the union type, so they cannot drift apart.

### R07 Use utility types
Derive instead of restating: `Partial<T>`, `Readonly<T>`, `Pick<T, K>`, `Omit<T, K>`, `Record<K, V>`, `ReturnType<F>`. Split a type into smaller named types only along real domain lines; over-split types are hard to follow in editor hovers and completions.

### R20 Do not trust any data
Everything crossing a boundary is `unknown` until validated. Validate at runtime with an existing schema library (Zod, Valibot, or ArkType) and infer the static type from the schema so the two cannot disagree:

```ts
import { z } from 'zod';

const User = z.object({ id: z.string(), email: z.string().email() });
type User = z.infer<typeof User>;

const user = User.parse(await response.json()); // throws on bad input
```

A cast (`as User`) is not validation; it silences the compiler and checks nothing. Client-side validation never replaces server-side validation. Never read from the DOM or URL and use the value without checking it.
