import assert from "node:assert/strict";
import { test } from "node:test";
import { LABELS } from "./labels.ts";
import { EVENT_ACTOR, STAGES, transition, type IssueEvent, type Stage } from "./lifecycle.ts";

type Outcome = Stage | "illegal";

/**
 * The outcome of every event at every stage, stated by hand. Never derive an
 * entry from `TABLE`: a copy of the lifecycle table can't disagree with it.
 */
const OUTCOMES = {
  "human-requests-spec": {
    Untracked: "NeedsSpec",
    NeedsSpec: "illegal",
    Respeccing: "illegal",
    Specced: "NeedsSpec",
    Queued: "illegal",
    InProgress: "illegal",
    Recovering: "illegal",
    Retrying: "illegal",
    PrOpen: "illegal",
    Blocked: "NeedsSpec",
  },
  "human-queues": {
    Untracked: "Queued",
    NeedsSpec: "illegal",
    Respeccing: "illegal",
    Specced: "Queued",
    Queued: "illegal",
    InProgress: "illegal",
    Recovering: "illegal",
    Retrying: "illegal",
    PrOpen: "illegal",
    Blocked: "Queued",
  },
  "spec-finished": {
    Untracked: "illegal",
    NeedsSpec: "Specced",
    Respeccing: "Specced",
    Specced: "illegal",
    Queued: "illegal",
    InProgress: "illegal",
    Recovering: "illegal",
    Retrying: "illegal",
    PrOpen: "illegal",
    Blocked: "illegal",
  },
  "spec-failed": {
    Untracked: "illegal",
    NeedsSpec: "Respeccing",
    Respeccing: "Blocked",
    Specced: "illegal",
    Queued: "illegal",
    InProgress: "illegal",
    Recovering: "illegal",
    Retrying: "illegal",
    PrOpen: "illegal",
    Blocked: "illegal",
  },
  picked: {
    Untracked: "illegal",
    NeedsSpec: "illegal",
    Respeccing: "illegal",
    Specced: "illegal",
    Queued: "InProgress",
    InProgress: "illegal",
    Recovering: "Retrying",
    Retrying: "illegal",
    PrOpen: "illegal",
    Blocked: "illegal",
  },
  "pr-opened": {
    Untracked: "illegal",
    NeedsSpec: "illegal",
    Respeccing: "illegal",
    Specced: "illegal",
    Queued: "illegal",
    InProgress: "PrOpen",
    Recovering: "illegal",
    Retrying: "PrOpen",
    PrOpen: "illegal",
    Blocked: "illegal",
  },
  "run-failed": {
    Untracked: "illegal",
    NeedsSpec: "illegal",
    Respeccing: "illegal",
    Specced: "illegal",
    Queued: "illegal",
    InProgress: "Recovering",
    Recovering: "illegal",
    Retrying: "Blocked",
    PrOpen: "illegal",
    Blocked: "illegal",
  },
  stopped: {
    Untracked: "illegal",
    NeedsSpec: "Blocked",
    Respeccing: "Blocked",
    Specced: "illegal",
    Queued: "Blocked",
    InProgress: "Blocked",
    Recovering: "Blocked",
    Retrying: "Blocked",
    PrOpen: "illegal",
    Blocked: "illegal",
  },
  "limit-hit": {
    Untracked: "illegal",
    NeedsSpec: "NeedsSpec",
    Respeccing: "Respeccing",
    Specced: "illegal",
    Queued: "Queued",
    InProgress: "Queued",
    Recovering: "Recovering",
    Retrying: "Recovering",
    PrOpen: "illegal",
    Blocked: "illegal",
  },
  "limit-cleared": {
    Untracked: "Untracked",
    NeedsSpec: "NeedsSpec",
    Respeccing: "Respeccing",
    Specced: "Specced",
    Queued: "Queued",
    InProgress: "InProgress",
    Recovering: "Recovering",
    Retrying: "Retrying",
    PrOpen: "PrOpen",
    Blocked: "Blocked",
  },
  "pr-merged": {
    Untracked: "illegal",
    NeedsSpec: "illegal",
    Respeccing: "illegal",
    Specced: "illegal",
    Queued: "illegal",
    InProgress: "illegal",
    Recovering: "illegal",
    Retrying: "illegal",
    PrOpen: "Untracked",
    Blocked: "illegal",
  },
  "pr-closed": {
    Untracked: "illegal",
    NeedsSpec: "illegal",
    Respeccing: "illegal",
    Specced: "illegal",
    Queued: "illegal",
    InProgress: "illegal",
    Recovering: "illegal",
    Retrying: "illegal",
    PrOpen: "Blocked",
    Blocked: "illegal",
  },
  "parent-done": {
    Untracked: "illegal",
    NeedsSpec: "illegal",
    Respeccing: "illegal",
    Specced: "Untracked",
    Queued: "illegal",
    InProgress: "illegal",
    Recovering: "illegal",
    Retrying: "illegal",
    PrOpen: "illegal",
    Blocked: "Untracked",
  },
  "parent-dropped": {
    Untracked: "illegal",
    NeedsSpec: "illegal",
    Respeccing: "illegal",
    Specced: "Blocked",
    Queued: "illegal",
    InProgress: "illegal",
    Recovering: "illegal",
    Retrying: "illegal",
    PrOpen: "illegal",
    Blocked: "illegal",
  },
} as const satisfies Record<IssueEvent, Record<Stage, Outcome>>;

/** Looks up a stated outcome. The wide type admits a new stage or event that `OUTCOMES` doesn't cover. */
function outcomeOf(stage: string, event: string): Outcome | undefined {
  const outcomes: Readonly<Record<string, Readonly<Record<string, Outcome | undefined>> | undefined>> = OUTCOMES;
  return outcomes[event]?.[stage];
}

for (const event of Object.keys(EVENT_ACTOR) as IssueEvent[]) {
  for (const stage of STAGES) {
    const expected = outcomeOf(stage, event);
    test(`${event} at ${stage}: ${expected ?? "no stated outcome"}`, () => {
      const pair = `the event "${event}" at the stage "${stage}"`;
      assert.ok(expected !== undefined, `OUTCOMES doesn't cover ${pair}`);
      const row = transition(stage, event);
      if (expected === "illegal") {
        assert.equal(row, undefined, `${pair} must be illegal`);
      } else {
        assert.equal(row?.to, expected, `${pair} must lead to "${expected}"`);
      }
    });
  }
}

/**
 * The label edits of the usage-limit events, stated by hand. Each stage that the event leaves alone
 * only gains or loses the Parked mark. No edit touches `recovered`, so a limit never spends the retry.
 */
const PARK = { add: [LABELS.waiting], remove: [] };
const PARK_RUN = { add: [LABELS.implement, LABELS.waiting], remove: [LABELS.inProgress] };
const UNPARK = { add: [], remove: [LABELS.waiting] };
const LIMIT_EDITS: readonly (readonly [IssueEvent, Stage, { readonly add: readonly string[]; readonly remove: readonly string[] }])[] = [
  ["limit-hit", "NeedsSpec", PARK],
  ["limit-hit", "Respeccing", PARK],
  ["limit-hit", "Queued", PARK],
  ["limit-hit", "InProgress", PARK_RUN],
  ["limit-hit", "Recovering", PARK],
  ["limit-hit", "Retrying", PARK_RUN],
  ...STAGES.map((stage) => ["limit-cleared", stage, UNPARK] as const),
];

for (const [event, stage, edit] of LIMIT_EDITS) {
  test(`${event} at ${stage}: adds ${edit.add.join(", ") || "nothing"} and removes ${edit.remove.join(", ") || "nothing"}`, () => {
    const row = transition(stage, event);
    assert.ok(row !== undefined);
    assert.deepEqual({ add: row.add, remove: row.remove }, edit);
  });
}
