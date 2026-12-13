---
id: R-FACTORY-004
applies_to: ["shared/config.ts", "shared/issue.ts", "shared/host.ts", "shared/real-host.ts", "spec/**", "implement/**", "setup/**", ".factory/**"]
status: accepted
---

# The Issue type classifies an issue

MUST: Classify an issue only by its GitHub Issue type. The Issue type picks the Spec template (`spec.templates`) and the Conventional Commit type (`commitTypes`).
MUST: Key `commitTypes` and `spec.templates` by Issue type name in the Repository config. The base names no Issue type.
MUST: Give an issue with no Issue type, or one that no rule matches, `defaultCommitType` and the full Spec template.
MUST: Give each extra Spec issue that the spec job opens the Issue type of its source issue.
MUST NOT: Read a label, such as `bug` or `enhancement`, to classify an issue, not even as a fallback.
MUST NOT: Create, rename, or delete an Issue type. Issue types belong to the organization, so a person manages them. The setup wizard only warns when the Repository config names an Issue type that the organization lacks.

## Why

Labels were the old way to classify an issue, and anyone with triage access can add, misspell, or remove one. GitHub's Issue type is one value per issue, the organization defines the set, and GitHub shows it on every issue. Reading both would give two sources of truth that can disagree, so the factory reads only the Issue type. A repository that a user account owns has only GitHub's default Issue types (Task, Bug, and Feature), so its Repository config can map only those. That limit is deliberate.

Issue types are shared across the organization, and a repository token usually can't change them, so the factory never manages them. It only checks that the names in the Repository config exist.

## Verify

The `rg` command catches only a rule that keys on the label `bug`, `enhancement`, or `documentation`, so a rule that keys on another label passes it. The tests cover the rest: the "ignores a bug label" tests in `test/spec.test.ts` and `test/implement.test.ts` check that a label never picks the Spec template or the commit type, and the `ruleFor` tests in `shared/issue.test.ts` check the one function that matches a rule.

    rg -n '\[\s*"(bug|enhancement|documentation)"\s*,' shared spec implement setup .factory --glob '!**/*.test.ts' && echo "FAIL: a rule keys on a classification label"
    npm test
