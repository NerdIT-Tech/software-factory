---
id: R-FACTORY-007
applies_to: ["docs/adrs/**", "AGENTS.md", ".factory/config.ts", "test/adrs.test.ts", "scripts/assign-adr-id.ts", "scripts/assign-adr-id.test.ts", "scripts/tree.ts"]
status: accepted
---

# An ADR has one status, lands as accepted, and gets its id at merge

MUST: Give an ADR one `status` for the whole ADR: `proposed`, `accepted`, `superseded`, or `deprecated`. Status is final once it is `superseded` or `deprecated`.
MUST: Merge an ADR only as `accepted`. A person's merge of the pull request that adds it is the acceptance, and no status flips afterward.
MUST: Give an ADR the sections `## Why` and `## Verify`, and one-line rules that start with `MUST:`, `MUST NOT:`, or `SHOULD:`.
MUST: Land an ADR in or before the pull request with its first code. In a multi-Story Spec, the Spec names the Story that lands it.
MUST: Cite an ADR id in code, a test, or a prompt only if that id is in the tree. A plan links to the draft instead.
MUST: Draft an ADR with the `R-FACTORY-NNN` placeholder and a `NNNN-` file name. Add at most one ADR per change. Right before merging, the person who merges runs `npm run adr:assign`, which gives the next free id to the id, the file name, every citation, and the pull request's title and body.
MUST: Replace an ADR with a new one that says `supersedes`. In the same pull request, the old ADR gains `superseded_by` and `status: superseded`, keeps its `applies_to`, and every citation of the old id moves to the new id or goes. Retire an ADR with no replacement as `deprecated` through the same route, with the reason in the pull request body.
MUST NOT: Enforce a `superseded` or `deprecated` ADR.
MUST NOT: Enforce a `proposed` ADR. It is context when a Spec names it.
MUST NOT: Report a finding on a line that the change didn't touch.
MUST NOT: Reuse an id.

## Why

Before this ADR, nothing said what `proposed` meant, who read it, or who accepted an ADR. `R-FACTORY-005` was `proposed` and most of its code had merged, yet `AGENTS.md` and the reviewer prompt ignored `status`, so reviewers enforced it anyway. Two plans also claimed the id `R-FACTORY-004`. Each rule here was decided in a ticket of the [ADR process: status, landing order, and ids](https://github.com/NerdIT-Tech/software-factory/issues/141) map.

- **Four statuses.** A person needs to know at a glance whether an ADR binds. `accepted` binds with no separate "implemented" state, and the two retired statuses are final, so no citation revives a dead rule. See [Which status values an ADR can take](https://github.com/NerdIT-Tech/software-factory/issues/143).
- **Only binding ADRs are enforced.** A draft rule that becomes a finding blocks work for a rule that nobody agreed to. The filter lives in `AGENTS.md` alone, so the reviewer prompt can't drift from it. Findings cover only changed lines, so an old violation doesn't block an unrelated change. See [How agents and reviewers treat an ADR by status](https://github.com/NerdIT-Tech/software-factory/issues/144).
- **An ADR lands as `accepted`, in or before its first code.** A rule that code cites has to exist in the tree, and a status that flips after the merge leaves a window where the rule binds without a record. See [When an ADR lands relative to its code](https://github.com/NerdIT-Tech/software-factory/issues/145).
- **The id is assigned at merge.** A draft with a placeholder never collides with another open change. One command gives the next free id everywhere, so the person who merges edits no id by hand. A duplicate from racing merges is fixed by a follow-up pull request. See [How a change gets an ADR id that no other change claims](https://github.com/NerdIT-Tech/software-factory/issues/146).
- **The merge is the acceptance.** The only preconditions are the ADR's form, which a test checks. See [Who accepts an ADR and what must be true first](https://github.com/NerdIT-Tech/software-factory/issues/147).
- **Supersession links both sides in one pull request.** The old ADR keeps its `applies_to`, so history still shows what it governed. See [How an ADR replaces or retires an earlier one](https://github.com/NerdIT-Tech/software-factory/issues/148).
- **A test checks the form.** Review then covers only rule compliance, globs, the quality of Verify, and supersession links. See [What a test enforces in docs/adrs/](https://github.com/NerdIT-Tech/software-factory/issues/149).

## Verify

`test/adrs.test.ts` checks each ADR's front matter, its `## Why` and `## Verify` sections, its rule lines, a unique id that matches the file number, no leftover placeholder, a status from the four values, and that every cited id exists and isn't `superseded` or `deprecated`. `scripts/assign-adr-id.test.ts` checks the assign-id command on a fixture tree. Review covers what the tests can't: rule compliance, `applies_to` globs, the quality of Verify, supersession links, and the rules on landing order and findings.

    npm test
