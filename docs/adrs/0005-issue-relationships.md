---
id: R-FACTORY-005
applies_to: ["shared/relationships.ts", "shared/host.ts", "shared/real-host.ts", "shared/lifecycle.ts", "shared/labels.ts", "spec/**", "implement/**", "pr-review/**", "prompts/specifier.md", "prompts/implementer.md", "prompts/reviewer.md", "prompts/spec-templates/**"]
status: proposed
---

# The factory reads issue relationships and writes them only in spec

MUST: Write a blocked-by or sub-issue link only in the spec stage's apply job (`specApply`), and only between issues in this repository. Every other job and every model only reads links.
MUST: Clear a Blocker only when it closes as completed. A Blocker that closes for any other reason, or that the factory can't read, is a Broken dependency.
MUST: Count as a Story only a sub-issue that `specApply` opened and that carries the Story marker. Only one level counts. The factory ignores every other sub-issue link.
MUST: Count a Parent's Blockers as Blockers of each of its Stories.
MUST: Decide whether an issue is Waiting, has a Broken dependency, or is a Parent in one shared function. The claim job, the next job, and the pr-review prepare job all call it.
MUST: Give the specifier an issue's links and the open issues only through its prompt or an input file that the factory writes for the run (R-FACTORY-006), never through a tool or a search.
MUST NOT: Remove or change a link, even one the factory wrote. A person corrects a wrong link.
MUST NOT: Implement a Parent directly, or reopen a closed Parent.
MUST NOT: Add a label or a stage that mirrors an issue relationship. GitHub's Blocked marker and the `is:blocked` search already show it.
MUST NOT: Change a door or a label in pr-review because of an issue relationship. A door records reversibility, not the order of work (R-FACTORY-002).
SHOULD: Add a fixed note to each review that names the linked issue's open Blockers, Broken dependencies, or Parent role. The note is information, not a finding.

## Why

A Dependency or a Parent changes which work can start, so every stage has to read it the same way. One shared function keeps the claim job and the review note from disagreeing. Only `specApply` writes links, and it only adds them, so a link that a person corrected never comes back. A label that mirrors a link would go stale, because GitHub fires no event when a person adds a link or a Blocker in another repository closes. A door records how hard a change is to reverse, not the order of work, and a door can't be lowered (R-FACTORY-002). Counting only marked sub-issues as Stories means a person's own sub-issue never turns a Spec into a Parent that claim would refuse.

Each rule was decided in a ticket of the [Issue relationship model for the factory](https://github.com/NerdIT-Tech/software-factory/issues/45) map, which links the detail.

This ADR stays `proposed` until the pull request for the last relationship Candidate merges. [The relationship ADR text and the stage Candidates](https://github.com/NerdIT-Tech/software-factory/issues/66) lists those Candidates. That last pull request sets this ADR to `accepted`.

## Verify

The `rg` command catches only a call that removes a link by one of the names it lists, so a removal that uses another name, or a change to a link, passes it. It doesn't check that only `specApply` writes links, or any rule other than the MUST NOT on removing a link. Tests cover the rest. Each relationship Candidate adds its tests and names them here before this ADR becomes `accepted`.

    rg -n 'removeSubIssue|removeBlockedBy|sub_issue.*DELETE' shared spec implement pr-review --glob '!**/*.test.ts' && echo "FAIL: the factory removes a link"
    npm test

These tests cover the rules so far:

- Writing split and declared Blocker links in the spec stage (#69): `test/spec.test.ts` "blocked-by on <spec>", "the specifier's Related issues", and "the links that specApply writes (R-FACTORY-005)"; `shared/real-host.test.ts` "the real host's relationship reads".
- Skipping Waiting issues and refusing Broken dependencies and Parents at claim (#71): `test/implement.test.ts` "the implement queue and issue relationships (R-FACTORY-005)".
