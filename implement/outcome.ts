// Reads what the implementer's run says about itself and decides which
// lifecycle event follows. The run succeeds only when it signals completion
// and leaves at least one commit.

import type { IssueEvent } from "../shared/lifecycle.ts";
import { isUsageLimit, usageLimitReset } from "../shared/usage-limit.ts";

/** The signals that mean the agent chose to stop, and why each one exists. */
export const STOP_SIGNALS = {
  SPEC_STALE: "the code changed so that the spec no longer applies",
  SPEC_PROTECTED: "the spec needs a change to a never-edit path, which agents never change",
  SPEC_BREAKING: "the spec needs a breaking change, which agents never ship",
  SPEC_GAP: "meeting a criterion needs new behavior that the spec doesn't permit",
} as const;
export type StopSignal = keyof typeof STOP_SIGNALS;

export type Outcome =
  | { readonly kind: "complete" }
  | { readonly kind: "stopped"; readonly signal: StopSignal; readonly reason: string }
  | { readonly kind: "failed"; readonly reason: string }
  | { readonly kind: "limit"; readonly resetsAt: Date | undefined };

/** The signal that a run finished its work. The implementer and the addresser both print it. */
export const COMPLETE = "<promise>COMPLETE</promise>";

function promise(name: string): string {
  return `<promise>${name}</promise>`;
}

/** Every signal that ends a run, for the runner's completion check. */
export const ALL_SIGNALS: readonly string[] = [COMPLETE, ...(Object.keys(STOP_SIGNALS) as StopSignal[]).map(promise)];

/** Matches one signal tag, whatever its name. */
const SIGNAL_TAG = /<promise>[A-Z_]+<\/promise>/g;

/**
 * Matches one `<reason>` block. A match never spans a second opening tag, so
 * a `<reason>` that the agent only mentions can't swallow a real signal.
 */
const REASON_BLOCK = /<reason>((?:(?!<reason>)[\s\S])*?)<\/reason>/g;

/** Returns the text of the last `<reason>` tag, or a default when the agent gave none. */
function reasonIn(stdout: string, fallback: string): string {
  const matches = [...stdout.matchAll(REASON_BLOCK)];
  const last = matches.at(-1)?.[1]?.trim();
  return last !== undefined && last !== "" ? last : fallback;
}

/**
 * Returns the signal tags that count in the output. A signal counts only when
 * its own line holds nothing but signal tags and `<reason>` tags, so a signal
 * in a sentence, a quotation, or a code span is the agent talking about a
 * signal, not emitting one.
 */
function emittedSignals(stdout: string): ReadonlySet<string> {
  const lines = stdout.replace(REASON_BLOCK, "").split("\n");
  const signalLines = lines.filter((line) => line.replace(SIGNAL_TAG, "").trim() === "");
  return new Set(signalLines.flatMap((line) => line.match(SIGNAL_TAG) ?? []));
}

/**
 * Judges a run from its output and the number of commits it made. A stop
 * signal wins over a completion signal, because a stop is the safer reading
 * when the agent emits both.
 */
export function judge(stdout: string, commitCount: number): Outcome {
  const emitted = emittedSignals(stdout);
  for (const signal of Object.keys(STOP_SIGNALS) as StopSignal[]) {
    if (emitted.has(promise(signal))) {
      return { kind: "stopped", signal, reason: reasonIn(stdout, STOP_SIGNALS[signal]) };
    }
  }
  if (!emitted.has(COMPLETE)) {
    // Test the whole output, because the CLI prints a limit message outside any reason tag.
    if (isUsageLimit(stdout)) {
      return { kind: "limit", resetsAt: usageLimitReset(stdout) };
    }
    return { kind: "failed", reason: reasonIn(stdout, "the run ended without a completion signal") };
  }
  if (commitCount === 0) {
    return { kind: "failed", reason: "the run signaled completion but made no commits" };
  }
  return { kind: "complete" };
}

/** Writes `time` in UTC as `2023-11-14 22:13 UTC`. */
function utc(time: Date): string {
  return `${time.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

type OutcomeOf<K extends Outcome["kind"]> = Extract<Outcome, { readonly kind: K }>;

/**
 * For each kind of outcome: the lifecycle event that follows the run, and
 * the sentence that reports it on the issue. A complete run is reported
 * after the pull request opens.
 */
const OUTCOMES: { readonly [K in Outcome["kind"]]: { readonly event: IssueEvent; describe(outcome: OutcomeOf<K>): string } } = {
  complete: { event: "pr-opened", describe: () => "The implementer finished." },
  stopped: { event: "stopped", describe: (outcome) => `The implementer stopped (${outcome.signal}: ${STOP_SIGNALS[outcome.signal]}). ${outcome.reason}` },
  failed: { event: "run-failed", describe: (outcome) => `The implementer failed. ${outcome.reason}` },
  // A usage limit spends no attempt: the issue waits for the limit to reset.
  limit: {
    event: "limit-hit",
    describe: (outcome) => `The implementer hit a usage limit. The issue is waiting for the limit to reset.${outcome.resetsAt === undefined ? "" : ` The limit resets at ${utc(outcome.resetsAt)}.`}`,
  },
};

/** Returns the lifecycle event that follows a run. */
export function eventFor(outcome: Outcome): IssueEvent {
  return OUTCOMES[outcome.kind].event;
}

/** Returns the sentence that reports a run on its issue. */
export function describeOutcome(outcome: Outcome): string {
  return (OUTCOMES[outcome.kind].describe as (value: Outcome) => string)(outcome);
}
