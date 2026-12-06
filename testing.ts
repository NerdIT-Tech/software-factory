// Public entry point: what a Repository config's tests need to run the real
// flows against the fake host. It only re-exports.

export { FakeHost } from "./test/fake-host.ts";
export type { AgentHandler, AgentReply, Files } from "./test/fake-host.ts";
export { runAddress, runImplement, runReview, runSpec } from "./test/harness.ts";
export type { IssueTrigger } from "./test/harness.ts";
export { branchFor } from "./shared/branch.ts";
export { ownerRules, ownershipDrift } from "./shared/codeowners.ts";
export { LABELS } from "./shared/labels.ts";
export { stageOf } from "./shared/lifecycle.ts";
export { templatePath } from "./spec/spec-template.ts";
