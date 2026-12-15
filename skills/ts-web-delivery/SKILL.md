---
name: ts-web-delivery
description: "Browser-side TypeScript performance and delivery, covering script loading with defer or modules, minimizing DOM reads and writes, progressive enhancement, lazy loading with dynamic import, web workers, compression, minification, and Lighthouse. Use for front-end TypeScript that runs in a browser, page speed, bundle size, main-thread jank, or 'should I use a library or plain JS'. Skip for Node-only or library code."
---

# ts-web-delivery

One job: get browser-bound TypeScript to the user quickly without blocking the main thread.

## Inputs

- Working (this task): the front-end entry points, the HTML that loads them, bundler config, and a performance measurement if one exists.
- Reference (every run): [the rules](references/rules.md). R43 is contested; R39 is adapted.

## Process

1. Measure first (R49): run Lighthouse or a profiler against a production build. Do not optimize a guess.
2. Fix loading before code (R39, R46, R47, R48), then main-thread work (R40, R50).
3. Re-measure. Report the before and after numbers, not just the change.

## Rules

Read [the rules](references/rules.md) before you apply them. Cite each rule by its ID.

## Output

A list of changes with measured before and after numbers, each tagged by rule ID.

## Check

Open the production build in a throttled-network browser profile and judge whether the page feels faster, not only whether the score moved.
