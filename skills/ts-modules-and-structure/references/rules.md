# ts-modules-and-structure rules

### R11 Avoid globals
ES modules already scope their names, so the old script-tag collision problem is mostly gone. What remains: writes to `globalThis` or `window`, `declare global` blocks that are not filling a real environment gap, mutable module-level singletons, and files with no `import` or `export`, which TypeScript treats as global scripts. Set `moduleDetection: "force"` to treat every file as a module, and export explicitly.

### R12 Avoid mixing with other technologies (contested)
Keep markup, styling, and logic separable. Component frameworks colocate them on purpose (JSX, CSS modules), so apply the principle as "separate concerns by module even when files sit together", not "separate file types". Do not assemble HTML strings from data by hand; that invites injection (see R20 and R24).

### R41 Allow configuration and translation
Gather values likely to change into one typed config object with defaults, validated once at startup (see R20), and pass it in rather than importing a global. Read environment variables in exactly one place. User-facing text goes through an i18n library using keys, not literals scattered through code.

### R45 Modularization
One job per module. When the same logic appears in two or three places and has to change together, extract a helper; do not build a generic helper for logic that merely looks similar. Export a small surface and keep the rest private.
