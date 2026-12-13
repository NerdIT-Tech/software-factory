// Every label the factory reads or writes, defined once.
//
// Spelling follows the convention "namespace: value", with a space after the
// colon. The names match the other factories that share this base.
//
// These files write labels:
// - shared/lifecycle.ts returns the edits. shared/issue.ts applies the issue
//   edits, and pr-review/jobs.ts and address-review/jobs.ts apply the pull
//   request edits.
// - spec/jobs.ts creates each extra spec issue with the candidate label.
// - address-review/jobs.ts adds the human-review label itself.
// - shared/ensure-labels.ts creates the labels in the repository.
//
// The guard in workflows.test.ts fails when any other file contains one of
// these names.

export const LABELS = {
  // Issue status. An issue carries at most one of these at a time.
  spec: "agent: spec",
  implement: "agent: implement",
  inProgress: "agent: in progress",
  prOpen: "agent: pr open",
  blocked: "agent: blocked",

  // Marks. These sit alongside a status label.
  candidate: "agent: candidate",
  recovered: "agent: recovered",
  waiting: "agent: waiting",
  needsHuman: "agent: needs human",
  humanReview: "agent: human review",
  retro: "agent: retro",
  drifted: "agent: drifted",

  // Pull request doors.
  doorOneWay: "door: one-way",
  doorTwoWay: "door: two-way",

  // How strongly a candidate is worth building.
  strengthStrong: "strength: strong",
  strengthExplore: "strength: explore",
} as const;

export type FactoryLabel = (typeof LABELS)[keyof typeof LABELS];

// A scope label marks the scope that a Spec targets. Its name depends on the
// Repository config, so it isn't an entry in LABELS. It sits alongside a status
// label and never changes stageOf. The spelling lives only in this file.
const SCOPE_PREFIX = "scope: ";

/** Returns the label for `scope`, such as `scope: widget`. It doesn't truncate the name. */
export function scopeLabel(scope: string): string {
  return `${SCOPE_PREFIX}${scope}`;
}

/** Returns true when `name` is a scope label. */
export function isScopeLabel(name: string): boolean {
  return name.startsWith(SCOPE_PREFIX);
}

/** The color and description that every scope label shares. */
export const SCOPE_LABEL_STYLE = {
  color: "bfdadc",
  description: "Factory: the scope that this Spec targets",
} as const;

export interface LabelDefinition {
  readonly name: string;
  readonly color: string;
  readonly description: string;
}

/** The colors and descriptions that the setup wizard applies to the repository. */
export const LABEL_DEFINITIONS: readonly LabelDefinition[] = [
  { name: LABELS.spec, color: "c5def5", description: "Factory: the specifier should expand this issue into a spec" },
  { name: LABELS.implement, color: "1d76db", description: "Factory: queued for the implementer" },
  { name: LABELS.inProgress, color: "fbca04", description: "Factory: the implementer is working on this issue" },
  { name: LABELS.prOpen, color: "0e8a16", description: "Factory: a pull request is open for this issue" },
  { name: LABELS.blocked, color: "d93f0b", description: "Factory: stopped, and a human must decide what happens next" },
  { name: LABELS.candidate, color: "0e8a16", description: "Factory: a spec exists, and a person decides whether to queue it" },
  { name: LABELS.recovered, color: "fef2c0", description: "Factory: a previous attempt failed and the factory is retrying" },
  { name: LABELS.waiting, color: "fef2c0", description: "Factory: waiting for a usage limit to reset" },
  { name: LABELS.needsHuman, color: "d93f0b", description: "Factory: the address rounds are spent and a human must finish this pull request" },
  { name: LABELS.humanReview, color: "d93f0b", description: "Factory: touches a path that needs human review" },
  { name: LABELS.retro, color: "c5def5", description: "Factory: filed by a retrospective after a merge" },
  { name: LABELS.drifted, color: "fef2c0", description: "Factory: a merged change touched a file this spec lists" },
  { name: LABELS.doorOneWay, color: "b60205", description: "Factory: hard to reverse after release, so a human decides" },
  { name: LABELS.doorTwoWay, color: "0e8a16", description: "Factory: easy to reverse" },
  { name: LABELS.strengthStrong, color: "5319e7", description: "Factory: real friction, a real seam, and low risk" },
  { name: LABELS.strengthExplore, color: "5319e7", description: "Factory: plausible gain that needs a judgment call" },
];
