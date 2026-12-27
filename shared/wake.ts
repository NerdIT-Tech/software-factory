// The wake job: restarts each Parked issue once its usage limit has reset.
//
// The limit belongs to the account, and both the spec flow and the implement
// flow park issues. The job reads the factory's own limit comment, which both
// flows write, and leaves an issue alone only while that comment names a reset
// time that hasn't passed.

import type { FactoryHost } from "./host.ts";
import { clearWaiting, isFactoryComment, type Issue } from "./issue.ts";
import { LABELS } from "./labels.ts";
import { stageOf } from "./lifecycle.ts";
import { WORKFLOW_FILES } from "./workflows.ts";

/** The comments that the spec flow and the implement flow write when a usage limit parks an issue. */
const LIMIT_COMMENT = /^The (?:specifier|implementer) hit a usage limit\./;
/** The sentence that the comments end with when the CLI named a time that the factory could read. */
const RESET_TIME = /The limit resets at (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC\./;
/** The comment drops the seconds, so the time counts as passed one minute after the time that it names. */
const GRACE_MS = 60_000;

/** Returns the reset time of the newest limit comment that the factory wrote, or undefined when it names none that can be read. */
function resetOf(issue: Issue): { readonly text: string; readonly at: number } | undefined {
  const newest = issue.comments.filter((comment) => isFactoryComment(comment) && LIMIT_COMMENT.test(comment.body)).at(-1);
  const text = newest === undefined ? undefined : RESET_TIME.exec(newest.body)?.[1];
  if (text === undefined) return undefined;
  const at = Date.parse(`${text.replace(" ", "T")}:00Z`);
  return Number.isNaN(at) ? undefined : { text: `${text} UTC`, at };
}

async function restart(host: FactoryHost, issue: Issue): Promise<void> {
  // Dispatch first, then remove the mark. If the job stops in between, the mark
  // stays, the dispatched run skips the issue because it is still Parked, and the
  // next run dispatches again and removes the mark. The reverse order could
  // leave an issue with no mark and no run.
  const stage = stageOf(issue.labels);
  if (stage === "NeedsSpec" || stage === "Respeccing") {
    await host.dispatch(WORKFLOW_FILES.spec, { issue: String(issue.number) });
  }
  await clearWaiting(host, issue.number);
}

/**
 * Wakes each Parked issue whose limit has reset, and prints one line for each
 * issue that it woke or left alone. Tries every issue, and then throws one error
 * that names each issue that failed. `now` is the current time: nothing here reads the clock.
 */
export async function wake(host: FactoryHost, now: Date): Promise<void> {
  const failed: string[] = [];
  for (const issue of await host.issues.list(LABELS.waiting)) {
    try {
      const reset = resetOf(issue);
      if (reset !== undefined && reset.at + GRACE_MS > now.getTime()) {
        console.log(`Left #${issue.number} alone: the limit resets at ${reset.text}.`);
        continue;
      }
      await restart(host, issue);
      console.log(`Woke #${issue.number}.`);
    } catch (error) {
      failed.push(`#${issue.number} (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  if (failed.length > 0) throw new Error(`wake failed for ${failed.join(", ")}`);
}
