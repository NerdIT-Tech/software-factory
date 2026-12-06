---
id: R-FACTORY-002
applies_to: ["shared/labels.ts", "shared/lifecycle.ts", "pr-review/**", "address-review/**", ".factory/**"]
status: accepted
---

# Door rules for every repository

MUST: Label every pull request `door: one-way` or `door: two-way`.
MUST: Label a pull request `door: one-way` when it touches a human-review path, which `tiers.humanReview` in the Repository config lists.
MUST: Decide what else makes a change one-way with deterministic door rules (`doorRules` in the Repository config). `pr-review/door.ts` applies them. A door rule answers one-way or nothing.
MUST: Spell the door labels only in `shared/labels.ts`. Other code uses `LABELS.doorOneWay` and `LABELS.doorTwoWay`.
MUST NOT: Run the addresser on a one-way door.
MUST NOT: Lower a door. The reviewer may raise it. No rule, job, or Repository config turns a one-way door into a two-way door.
SHOULD: Label everything else `door: two-way`.

## Why

A change that is easy to undo can ship on a reviewer's word. A change that is hard to undo after release, such as one to a published surface, needs a person to approve it. The factory can't tell which is which without a rule, so each repository states its one-way changes in its Repository config, and the base enforces the result the same way everywhere. Spelling the labels in one file keeps a typo from creating a door that nothing checks. Letting only the reviewer raise a door means a mistake can make a change safer but never riskier.

## Verify

    rg -n "door: one-way" . --glob '!shared/labels.ts' --glob '!node_modules' --glob '!*.md' --glob '!test/**' && echo "FAIL: door label spelled outside shared/labels.ts"
    npm test
