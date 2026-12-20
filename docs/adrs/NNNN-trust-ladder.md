---
id: R-FACTORY-NNN
applies_to: ["contract.ts", ".factory/config.ts", "shared/trust*.ts", "pr-review/**", "address-review/**", "closeout/**", "test/trust*.test.ts", "scripts/check-promotion*.ts", "docs/adrs/**"]
status: accepted
---

# A Slice climbs the Trust ladder on independent Evidence and drops on a signal

MUST: Hold trust per Slice: one decision type (merge approval, automatic fix of a review finding, or Door classification), one Door, and one path tier.
MUST: Put each Slice at one of four Rungs: (1) a person decides, (2) shadow, (3) the factory decides and a person audits, (4) the factory decides with no audit. A Slice with no trust entry is at Rung 1.
MUST: Use the final Door for a merge or fix Slice, and the Door the factory classified for a classification Slice.
MUST NOT: Let a Slice with Door one-way leave Rung 1. For classification, only the two-way value can climb.
MUST NOT: Lower a Door or remove a person from a one-way change. This ADR amends nothing in `R-FACTORY-002`.
MUST NOT: Let any Rung decide what to build, approve a Spec, or promote a Slice. A person does each.
MUST NOT: Let a Repository config hold a Slice above the highest Rung that the Factory base allows for it, or set a threshold below the lowest value that the Factory base allows.
MUST: Count a source as Evidence only if no agent wrote its inputs or can change them in the same change. Only checks on the base branch count.
MUST NOT: Count agreement between the reviewer and the implementer as Evidence.
MUST: Promote only on a person's verdict plus at least one of: a post-merge outcome, an independent CI or test result, or a mutation or property-test result. No source counts alone.
MUST: Count a person's verdict only if it was recorded before they could see the factory's. A silent merge is "no verdict".
MUST: Record one marker comment per pull request and decision type (per finding for fixes), against the strictest path tier, and hide it from the person until they act.
MUST: Compare with a deterministic `closeout` job, never an agent. Outcomes are match, unsafe miss, cautious miss, and no verdict.
MUST: Count a marker only if the factory's identity wrote it and it was never edited. Treat any other marker as no verdict, and treat a failed demotion marker as live.
MUST: Make a Slice eligible after 20 (Rung 2 to 3) or 50 (Rung 3 to 4) consecutive matches within 90 days, with no unsafe miss.
MUST: Reset the run on any of three must-catch misses: a merge on a `tiers.humanReview` path, a two-way label where a person said one-way, or a merge with a failing required check.
MUST: Close a 14-day post-merge window for every counted pull request before a promotion pull request opens. A config can lengthen it, never shorten it.
MUST: Promote through a pull request that edits one trust entry per Slice, and enforce the rules with a deterministic base check.
MUST: Demote a Slice at Rung 3 or 4 straight to Rung 2, with the run reset to zero, on a revert, a person-labeled escaped defect, or a Door raised after merge.
MUST: Treat a two-way change whose revert is not clean as a Door misclassification. No time threshold applies.
MUST: Write the demotion marker with a deterministic job. The lower of the marker and the config entry applies, and the job then opens a pull request to sync the entry.
MUST: Write at most one demotion marker per Slice per pull request. A later trigger adds a linked comment that counts as nothing.
MUST NOT: Re-promote a demoted Slice without a fresh run of matches recorded after the demotion.
MUST NOT: Let a Slice leave Rung 1 until the Candidate that records its Evidence has a passing test showing that the read it depends on works. If a read fails, nothing promotes.

## Why

The factory turns a person's decision about what to build into merged, verified change. People can step back from execution only when evidence shows that the factory decides as well as they do, and a rule that isn't written down can't bind an agent or a reviewer. Each rule here was decided in a ticket of the [trust ladder](https://github.com/NerdIT-Tech/software-factory/issues/170) map. The resolution of [The trust ladder ADR text and its Candidates](https://github.com/NerdIT-Tech/software-factory/issues/179) fixed the text.

- **A Slice and four Rungs.** Trust is earned for one kind of decision at one risk level, so a good record on small changes never carries over to a risky one. A Rung is defined by who decides and who can overrule. A person keeps the choice of what to build, Spec approval, and promotion at every Rung. See [What a rung is and what the unit of trust is](https://github.com/NerdIT-Tech/software-factory/issues/172).
- **Independent Evidence.** The reviewer and the implementer are both models, so they can share blind spots, and their agreement proves nothing. A person's verdict recorded before they saw the factory's, plus one independent source, is the least that shows the factory decides as well as they do. See [What counts as evidence for a promotion](https://github.com/NerdIT-Tech/software-factory/issues/173).
- **Shadow mode.** A hidden marker comment is the best durable store that the factory can read. Recording against the strictest tier, hiding the marker until the person acts, and comparing with a deterministic job keep the comparison honest. A marker that someone edited or another identity wrote can't be trusted, so it counts as no verdict. See [What shadow mode records and how it is compared](https://github.com/NerdIT-Tech/software-factory/issues/174).
- **Promotion.** A run of consecutive matches with no unsafe miss, three must-catch resets, and a closed post-merge window make eligibility measurable. One trust entry per pull request and a deterministic base check keep each promotion reviewable. See [The promotion rule](https://github.com/NerdIT-Tech/software-factory/issues/175).
- **Demotion.** A Slice that drops on a signal, and not on a person's review, falls before the next bad merge. The lower of the marker and the config entry applies at once. Re-promotion starts from zero. See [What triggers demotion and what makes it automatic](https://github.com/NerdIT-Tech/software-factory/issues/176).
- **One-way Doors stay with a person.** A one-way Slice never climbs, which amends nothing in `R-FACTORY-002`. A classification Slice uses the Door that the factory classified, so a two-way label where a person said one-way is an unsafe miss. See [Whether one-way doors ever climb a rung](https://github.com/NerdIT-Tech/software-factory/issues/177).
- **A clean revert.** A two-way change is cheap to reverse only if its revert is clean, so a revert that isn't clean shows a Door misclassification. See [How a two-way door's revert cost is measured after merge](https://github.com/NerdIT-Tech/software-factory/issues/178).
- **Fail closed on unconfirmed reads.** After a merge, the factory reads only a `merged` boolean today. No Slice leaves Rung 1 until the Candidate that records its Evidence has a passing test for the read it depends on. A 14-day window, one demotion marker per Slice per pull request, and a classification Slice's Door were settled in [The trust ladder ADR text and its Candidates](https://github.com/NerdIT-Tech/software-factory/issues/179). See [What outcome evidence the factory can read today](https://github.com/NerdIT-Tech/software-factory/issues/171).

## Verify

`test/adrs.test.ts` checks this ADR's form: its front matter, its `## Why` and `## Verify` sections, its rule lines, and that every cited id exists. Review covers what a test can't: that no rule lowers a Door or removes a person from a one-way change, and the `applies_to` globs. Later Candidates add a test for each rule that they carry out.

    npm test
