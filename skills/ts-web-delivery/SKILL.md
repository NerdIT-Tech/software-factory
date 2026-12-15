---
name: ts-web-delivery
description: "Browser-side TypeScript performance and delivery, covering script loading with defer or modules, minimizing DOM reads and writes, progressive enhancement, lazy loading with dynamic import, web workers, compression, minification, and Lighthouse. Use for front-end TypeScript that runs in a browser, page speed, bundle size, main-thread jank, or 'should I use a library or plain JS'. Skip for Node-only or library code."
---

# ts-web-delivery

One job: get browser-bound TypeScript to the user quickly without blocking the main thread.

## Inputs

- Working (this task): the front-end entry points, the HTML that loads them, bundler config, and a performance measurement if one exists.
- Reference (every run): the rules below. R43 is contested; R39 is adapted.

## Process

1. Measure first (R49): run Lighthouse or a profiler against a production build. Do not optimize a guess.
2. Fix loading before code (R39, R46, R47, R48), then main-thread work (R40, R50).
3. Re-measure. Report the before and after numbers, not just the change.

## Rules

### R38 Do not yield to web browser whims
Write to standards and detect features instead of sniffing browsers. Set the supported-browser target once (browserslist, `target` and `lib` in tsconfig) rather than special-casing in code.

### R39 Place scripts at the bottom of the page (adapted)
The goal is not to block rendering. Today that is met from the head with `<script type="module" src="...">` (deferred by default) or `<script defer src="...">`; use `async` only for scripts that depend on nothing else.

### R40 Keep DOM access to a minimum
Reads and writes to the DOM are expensive. Cache element references, batch all reads before all writes to avoid layout thrashing, and build new nodes in a `DocumentFragment` or template and insert once. Use event delegation for long lists. If a framework owns the DOM, let it batch.

### R42 Progressive Enhancement
Where the page is content (links, forms, articles), make the baseline work without JavaScript and let scripts enhance it. For an app that cannot function without JavaScript, state that choice explicitly instead of drifting into it.

### R43 Raw JavaScript is faster (contested)
Native code beats a library in a micro-benchmark, but that is rarely what the user feels. Replace a dependency with a native API when the replacement is equivalent and simpler. Keep a maintained library when it carries correctness, accessibility, or maintenance value that you would otherwise write and own yourself. Check the bundle analyzer and a profile before removing anything.

### R46 Lazy-Loading
Split at feature or route boundaries with dynamic `import()` so the first load carries only what the first screen needs. Do not lazy-load code the first paint depends on.

### R47 Compress the files
Enable Brotli or gzip at the server or CDN. This is deployment configuration, not application code. Verify with the `content-encoding` response header.

### R48 Minify the code
Let the bundler (Vite, esbuild, Rollup, webpack) minify and emit source maps. Do not hand-minify or commit minified output.

### R49 Use Google Lighthouse
Run it in DevTools or CI against a production build. Treat the score as a diagnostic that points at problems, not as the goal. Prefer field data (real users) for decisions when you have it.

### R50 Use Web Workers
Move CPU-heavy work (large parsing, transforms, crypto) off the main thread. Workers cannot touch the DOM. Type the message contract between thread and worker as a discriminated union, and transfer large buffers instead of copying them.

## Output

A list of changes with measured before and after numbers, each tagged by rule ID.

## Check

Open the production build in a throttled-network browser profile and judge whether the page feels faster, not only whether the score moved.
