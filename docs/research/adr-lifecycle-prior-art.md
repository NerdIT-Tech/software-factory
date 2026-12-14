# ADR and RFC lifecycle prior art

Research for [issue #142](https://github.com/NerdIT-Tech/software-factory/issues/142), a child of map #141. It compares how five decision-record processes handle status values, id reservation while a proposal is open, acceptance, and supersession. It then asks which mechanisms fit a repository where an agent and a person write ADRs in pull requests and each ADR takes the next sequential `R-FACTORY-*` id.

Sources are each project's own process documents, read on 2026-12-14.

## Summary

| Process | Status values | When the id is fixed | Who accepts | Supersession |
| --- | --- | --- | --- | --- |
| Nygard ADR | proposed, accepted, deprecated, superseded | At creation, next number in sequence | "Project stakeholders" (unnamed) | Keep the old record and mark it superseded, with a reference to the replacement |
| MADR | proposed, rejected, accepted, deprecated, superseded by ADR-NNNN | At creation, next number in sequence | Optional `decision-makers` field | Status `superseded by ADR-NNNN`; no procedure |
| Python PEP | Draft, Accepted, Provisional, Deferred, Rejected, Withdrawn, Final, Active, Superseded | Author picks it in the draft PR; an editor confirms or assigns it before merge | Steering Council or a PEP-Delegate | `Replaces` on the new PEP, `Superseded-By` on the old one |
| Kubernetes KEP | provisional, implementable, implemented, deferred, rejected, withdrawn, replaced | The number of a tracking issue opened first | Named `approvers` from the affected SIGs, plus a PRR approver | `replaces` on the new KEP, `superseded-by` on the old one, old status `replaced` |
| Rust RFC | (Open PR), FCP, then merged (active), closed, or postponed | The pull request number, after the PR opens | The relevant sub-team, through a final comment period | Minor amendments in follow-up PRs; a large change is a new RFC with a note on the original |

None of the ADR formats (Nygard, MADR) solves id collisions: both take "the next number" at creation time, which is exactly the race this repository hit. The three large processes each avoid the race by deriving the id from something that only one change can own: an editor's assignment (PEP), a tracking issue number (KEP), or a pull request number (RFC).

## Nygard ADRs

Source: [Michael Nygard, "Documenting Architecture Decisions"](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions).

- **Ids.** "ADRs will be numbered sequentially and monotonically. Numbers will not be reused." The post says nothing about two writers taking the same number.
- **Status.** "A decision may be 'proposed' if the project stakeholders haven't agreed with it yet, or 'accepted' once it is agreed." A later decision can mark it "deprecated" or "superseded" with a reference to its replacement.
- **Acceptance.** Agreement by "the project stakeholders". No role or precondition is named.
- **Supersession.** "If a decision is reversed, we will keep the old one around, but mark it as superseded." The old record stays; only its status changes.

## MADR

Source: [MADR, Markdown Architectural Decision Records](https://adr.github.io/madr/).

- **Ids.** Files are named `NNNN-title-with-dashes.md`, using "the next number in sequence" when you create the ADR. With categories, numbers are unique only within a category. The page says nothing about numbering conflicts.
- **Status.** An optional front matter field: `proposed | rejected | accepted | deprecated | … | superseded by ADR-0123`. The `…` marks the list as open.
- **Acceptance.** Optional `decision-makers`, `consulted`, and `informed` fields record who took part. MADR doesn't define an approval step.
- **Supersession.** Only the status value `superseded by ADR-NNNN`. No rule requires a back-link on the new ADR.
- **Other.** An optional `date` field records when the decision was last updated.

## Python PEPs

Source: [PEP 1, PEP Purpose and Guidelines](https://peps.python.org/pep-0001/).

- **Ids.** An author who opens a draft by pull request picks a number and names the file to match. A PEP editor checks the draft and "will assign them a number if they have not". Core developers with write access "may claim PEP numbers directly by creating and committing a new PEP". The `Created` header records the date the PEP got its number. A small editor group is the arbiter, so two drafts can't keep the same number past review.
- **Status.** Draft (start), Accepted, Provisional (accepted, but may still change after user feedback), Deferred, Rejected, Withdrawn, Final, Active (for Process and Informational PEPs that never complete), and Superseded. An Accepted PEP can still become Rejected or Withdrawn only while it has not shipped.
- **Acceptance.** The Steering Council, or a PEP-Delegate that it approves, decides. The PEP must be "a clear and complete description of the proposed enhancement" and a net improvement. A reference implementation is not needed for Accepted, but "must be completed before any PEP is given status 'Final'". This splits "decided" (Accepted) from "done" (Final).
- **Record of the decision.** When a PEP is Accepted, Rejected, or Withdrawn, a `Resolution` header links to the post that announced the decision.
- **Supersession.** The old PEP gets a `Superseded-By` header. "The newer PEP must have a Replaces header containing the number of the PEP that it rendered obsolete." Both sides carry the link.

## Kubernetes KEPs

Sources: [KEP-0000, the KEP process](https://github.com/kubernetes/enhancements/blob/master/keps/sig-architecture/0000-kep-process/README.md), [the KEP README](https://github.com/kubernetes/enhancements/blob/master/keps/README.md), [the `kep.yaml` template](https://github.com/kubernetes/enhancements/blob/master/keps/NNNN-kep-template/kep.yaml), [the KEP template](https://github.com/kubernetes/enhancements/blob/master/keps/NNNN-kep-template/README.md), and [production readiness review](https://github.com/kubernetes/community/blob/master/sig-architecture/production-readiness.md).

- **Ids.** "KEPs are now prefixed with their associated tracking issue number." An author opens an enhancement issue first, and its GitHub issue number becomes the KEP number. GitHub hands out issue numbers, so no two KEPs can claim the same one. KEP-0000 describes the older scheme, a `draft-YYYYMMDD-my-title.md` file name with the number assigned later, which the tracking-issue scheme replaced.
- **Status.** Kept in `kep.yaml`: `provisional` ("proposed and is actively being defined"), `implementable` ("the approvers have approved this KEP for implementation"), `implemented`, `deferred`, `rejected` (kept as a historical document), `withdrawn`, and `replaced`.
- **Acceptance.** `approvers` is a required list, "drawn from the impacted SIGs", and should differ from the authors. "The approvers are the individuals who decide when to move this KEP to the `implementable` state." Before a KEP targets a release, the template's sign-off checklist requires, among other items, approval as `implementable`, a test plan, graduation criteria, and a completed and approved production readiness review. The PRR approver is recorded in a separate `prod-readiness/<sig>/<KEP number>.yaml` file.
- **Supersession.** `replaces` on the new KEP lists the KEPs it replaces, and "those KEPs should list this KEP in their `superseded-by`". Using `superseded-by` "should be paired with this KEP moving into the `Replaced` status".

## Rust RFCs

Source: [the rust-lang/rfcs README](https://github.com/rust-lang/rfcs/blob/master/README.md).

- **Ids.** An author copies the template to `text/0000-my-feature.md`. After the pull request opens, the author renames the file to the PR number and fills in the "RFC PR" link. The number is never chosen by hand, so it can't collide.
- **Status.** An open PR is under discussion. A sub-team member moves to a final comment period (FCP) with a disposition: merge, close, or postpone. A merged RFC is "active", which means it may be implemented, but this is "not a rubber stamp" and doesn't guarantee that the feature ships. Status lives in where the PR ended up, not in a front matter field.
- **Acceptance.** The relevant sub-team decides. FCP starts only when all sub-team members sign off on the disposition, the argument for it is clearly stated, and no strong consensus outside the sub-team opposes it. FCP lasts ten calendar days.
- **Supersession.** After merge, an RFC "should generally not be substantially changed". Very minor changes go in as amendments. A substantial change is a new RFC, with a note added to the original. The README doesn't use the word "superseded".

## What fits sequential `R-FACTORY-*` ids written in pull requests

This repository's constraints: an agent and a person both write ADRs; each ADR lands in a pull request; `docs/adrs/` is a human-review path, so every ADR change is a one-way door (R-FACTORY-002); and ids must stay sequential (`R-FACTORY-007`, `R-FACTORY-008`, and so on). A PR number or an issue number is not sequential across ADRs, so the RFC and KEP schemes don't fit as they are. Their idea does fit: let one shared, authoritative place hand out the id, so that two open changes can't both claim it.

### Id reservation

Options, from strongest to weakest:

1. **Reserve the id on `main` before writing the ADR (PEP-editor style, mechanised).** The ADR's first landing on `main` is a short `status: proposed` stub, or a line in an index file. Git then serializes the claim: the second change to take the same id hits a merge conflict or fails a test. A test that every file in `docs/adrs/` has a unique `id` and that ids form a gapless sequence catches the collision in CI. Cost: an extra pull request per ADR, and each one is a one-way door.
2. **Keep the number open until merge (RFC style, adapted).** The ADR is written with a placeholder such as `R-FACTORY-NNN` and a `0000-` file name. The id is assigned as the last step before merge, as the next free number on `main`. A test fails while a placeholder remains, so the PR can't merge unnumbered. Two open PRs never collide, because neither holds a number. Cost: cross-references in other open changes, such as a Spec that cites the new rule, can't use the final id until it merges.
3. **Reserve through a tracking issue (KEP style, adapted).** An ADR's tracking issue claims the next id in its title or a label, and the factory or a person checks open issues for the highest claimed id. This needs a query over open issues and is the easiest to get wrong; the KEP scheme works only because GitHub, not a person, assigns the number.

For this repository, option 2 has the smallest moving parts and makes the collision impossible rather than detected. Option 1 suits cases where other work must cite the id before the ADR merges. Either one should come with the uniqueness test, since no code parses ADR front matter today.

### Status values

- Nygard's four values (proposed, accepted, deprecated, superseded) cover what the existing ADRs use. MADR adds `rejected`, which matters only if rejected ADRs are kept in the repository. Under option 2, a rejected ADR is a closed PR and never gets an id, which matches Rust's practice.
- PEP's split of Accepted from Final, and KEP's split of implementable from implemented, address a real case here: `R-FACTORY-005` is `proposed` on `main` while most of its code has merged and reviewers enforce it. Either an ADR merges only as `accepted` (status lives in the PR, as in Rust), or the process names a status for "decided, code in progress" and says how agents treat it.
- KEP's `replaced` and PEP's `Superseded` make supersession a status, not only a link.

### Acceptance

- Rust's rule that the deciders sign off on a stated disposition before the final period, and KEP's rule that approvers differ from authors, both translate to: an agent may write or change an ADR, but only a person accepts it. The one-way door already requires a person's approval of the pull request (R-FACTORY-002), so merging the PR can be the acceptance act, as in Rust.
- PEP's `Resolution` header and KEP's `approvers` list record who decided. A pull request already records its approver, so a front matter field is optional.
- KEP's sign-off checklist (test plan, graduation criteria) is a model for a precondition such as "name the test that enforces each MUST rule", if the map decides acceptance needs one.

### Supersession

- Use the two-sided link from PEP and KEP: the new ADR lists `replaces` (or `supersedes`), and the old ADR gets `superseded_by` and a `superseded` status in the same pull request. A test can check that both sides agree.
- Follow Rust and Nygard on edits: after acceptance, change an ADR only for small corrections. A change to a rule is a new ADR that supersedes the old one, and numbers are never reused.

## Gaps

- Nygard and MADR give no procedure for id collisions or for who accepts; their guidance is a format, not a process.
- The KEP README states that the number comes from the tracking issue but doesn't describe the steps; KEP-0000 still describes the older draft-file scheme.
- PEP 1 marks `Resolution` as optional in its header list but required for Standards Track PEPs in the text.
