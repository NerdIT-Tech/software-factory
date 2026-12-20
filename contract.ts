// Public entry point: the contract between the base and a Repository config.
// It only re-exports. `sectionOf` is the one runtime export, because a
// Repository config calls it when it checks a spec.

export type { DoorRule, DoorRuleInput, DoorVerdict, PathTiers, RepoConfig, RevisionReader, ScopeResult, SpecCheckInput } from "./shared/config.ts";
export { sectionOf } from "./spec/spec-output.ts";
export type { DecisionType, Rung, Slice, SliceDoor, TrustEntry, TrustThresholds } from "./shared/trust.ts";
