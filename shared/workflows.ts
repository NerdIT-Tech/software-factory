// The factory's workflow files. A job that retries or chains a flow dispatches
// one of these, because a label edit made with the default workflow token
// starts no workflow.

export const WORKFLOW_FILES = {
  spec: "factory-spec.yml",
  implement: "factory-implement.yml",
  review: "factory-pr-review.yml",
  address: "factory-address-review.yml",
  closeout: "factory-closeout.yml",
} as const;
