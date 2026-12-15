# Rule ledger

One row per rule in the source guide, numbered as in its table of contents. Statuses:

- kept: followed as the source states it
- adapted: kept, with a changed rationale, tool, or detail (the note says which)
- contested: applied as a default that may be overruled with a stated reason
- overridden: the pack deliberately departs from the source

Source: andredesousa/typescript-best-practices (MIT). Each rule's text lives in exactly one skill, the Home column.

| ID | Rule | Home | Status | Note |
|---|---|---|---|---|
| R01 | Follow conventions | ts-project-setup | kept | Encode the team's style in linter and formatter config; the source suggests the Airbnb guide as a base. |
| R02 | Testing | ts-project-setup | kept | New features and modules ship with tests. |
| R03 | Strict configuration | ts-project-setup | adapted | The source sets `strict` plus three extra flags; `strict` itself covers at least eight (see skill). Source flag list kept. |
| R04 | Avoid any, prefer unknown | ts-type-design | adapted | Ban on untyped any kept. Pack annotates boundaries and lets inference handle locals, where the source leans toward annotating everything. |
| R05 | Strings should be safe | ts-type-design | kept | Literal unions instead of string. |
| R06 | Call things by their name | ts-readability | kept | Names state intent, not a hard-coded value. |
| R07 | Use utility types | ts-type-design | kept | Derive types; split only along domain lines. |
| R08 | Use const and let | ts-readability | kept | const by default, never var. |
| R09 | Use === instead of == | ts-readability | kept | One optional team exception for == null, stated explicitly. |
| R10 | Use shortcut notation sparingly | ts-readability | kept | Literals over constructors; no clever shorthand. |
| R11 | Avoid globals | ts-modules-and-structure | adapted | ES modules already scope names; the remaining hazards are globalThis writes, ambient declarations, and files that are not modules. |
| R12 | Avoid mixing with other technologies | ts-modules-and-structure | contested | Frameworks colocate markup, style, and logic by design. Keep the principle as separable concerns, not separate file types. |
| R13 | Avoid heavy nesting | ts-functions-and-flow | kept | Guard clauses and extraction. |
| R14 | Avoid long functions | ts-functions-and-flow | adapted | The 5 to 10 line target is a heuristic. The real test is one job at one level of abstraction. |
| R15 | Reduce function parameters | ts-functions-and-flow | kept | Options object past two or three. |
| R16 | Do not use flags as function parameters | ts-functions-and-flow | kept | Split the function. |
| R17 | Comment as much as needed but not more | ts-readability | kept | Explain why; delete commented-out code. |
| R18 | Use the fastest way to loop arrays | ts-functions-and-flow | contested | Conflicts with R19. Default is readability; swap loops only for early exit, sequential await, or a measured hot path. |
| R19 | Prefer array methods | ts-functions-and-flow | kept | Default for transformations. |
| R20 | Do not trust any data | ts-type-design | kept | Validate at boundaries with an existing schema library. |
| R21 | Do not use short-hand | ts-readability | kept | Always braces; let the formatter handle semicolons. |
| R22 | Use parameter defaults | ts-functions-and-flow | kept | Defaults over || fallbacks. |
| R23 | Use spread and destructuring | ts-functions-and-flow | kept | Note that spread copies are shallow. |
| R24 | Use template literals | ts-readability | kept | Never build queries or markup from untrusted input this way. |
| R25 | End the switches with defaults | ts-functions-and-flow | adapted | Closed unions get an exhaustiveness check in default; open inputs get a real fallback. |
| R26 | Use the prefix is and has for Booleans | ts-readability | kept | Also can and should; avoid negated names. |
| R27 | Declarations on top | ts-readability | overridden | Pack declares at first use in the narrowest scope. Top-loading forces let plus late assignment, which fights R08 and R28. |
| R28 | Initialize variables | ts-readability | kept | Initialize at declaration. |
| R29 | Use iterators and generators | ts-async-and-errors | kept | Streams, lazy sequences, pagination. |
| R30 | Prefer pure functions | ts-functions-and-flow | kept | I/O at the edges. |
| R31 | Prefer immutability | ts-functions-and-flow | kept | readonly, Readonly, as const. |
| R32 | Avoid side effects | ts-functions-and-flow | kept | Centralize them. |
| R33 | Avoid magic numbers | ts-readability | kept | Named constants; the source cites a TSLint rule, use ESLint. |
| R34 | Avoid conditionals | ts-functions-and-flow | contested | The goal is one job per function, not zero ifs. Discriminated unions often beat polymorphism in TypeScript. |
| R35 | Handle JavaScript errors | ts-async-and-errors | kept | Throw Error objects; narrow unknown in catch. |
| R36 | Prefer promises over callbacks | ts-async-and-errors | adapted | Recommendation kept. The source's speed rationale is dropped: promises do not make code faster. |
| R37 | Do not use weird JavaScript features | ts-readability | adapted | Kept, with the nuance that void marks an intentional floating promise. |
| R38 | Do not yield to web browser whims | ts-web-delivery | kept | Standards and feature detection. |
| R39 | Place scripts at the bottom of the page | ts-web-delivery | adapted | defer and module scripts achieve the goal from the head. |
| R40 | Keep DOM access to a minimum | ts-web-delivery | kept | Batch reads and writes. |
| R41 | Allow configuration and translation | ts-modules-and-structure | kept | Typed config object; i18n keys. |
| R42 | Progressive Enhancement | ts-web-delivery | kept | Applies to content sites; app-only SPAs should state the choice. |
| R43 | Raw JavaScript is faster | ts-web-delivery | contested | Micro-speed is rarely decisive. Replace a dependency with a native API when it is equivalent; measure first. |
| R44 | Organize and remove unused imports | ts-project-setup | adapted | The source cites TSLint rules; use compiler flags and typescript-eslint. |
| R45 | Modularization | ts-modules-and-structure | kept | One job per module; shared helper for logic that must change together. |
| R46 | Lazy-Loading | ts-web-delivery | kept | Dynamic import at feature boundaries. |
| R47 | Compress the files | ts-web-delivery | kept | Server or CDN configuration, verified by response header. |
| R48 | Minify the code | ts-web-delivery | kept | Bundler's job. |
| R49 | Use Google Lighthouse | ts-web-delivery | kept | Diagnostic on a production build. |
| R50 | Use Web Workers | ts-web-delivery | kept | CPU-heavy work off the main thread. |
