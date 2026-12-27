// Moves an issue through one event, once for each workflow run.

import type { FactoryHost } from "./host.ts";
import { isFactoryComment, type Issue } from "./issue.ts";
import { plan, stageOf, type IssueEvent, type Stage } from "./lifecycle.ts";
import { WORKFLOW_FILES } from "./workflows.ts";

/** The record that the move's comment carries, so a rerun can read the decision back. It stays hidden in the rendered comment. */
const RECORD = /<!-- factory-move event=(\S+) from=(\S+) to=(\S+) run=(\S+) -->/g;

function recordOf(event: IssueEvent, from: Stage, to: Stage, runUrl: string): string {
  return `<!-- factory-move event=${event} from=${from} to=${to} run=${runUrl} -->`;
}

/** Returns the stage that the factory's comment for this run and event says the move started from, or undefined when no such comment exists. */
function recordedFrom(issue: Issue, event: IssueEvent, runUrl: string): string | undefined {
  for (const comment of issue.comments.filter(isFactoryComment)) {
    for (const match of comment.body.matchAll(RECORD)) {
      // `\S+` ends the URL at whitespace, so `.../runs/12` never matches `.../runs/123`.
      if (match[1] === event && match[4] === runUrl) return match[2];
    }
  }
  return undefined;
}

/**
 * Moves an issue through `event` once for the workflow run at `runUrl`, and
 * posts the comment that `comment` returns for the stage that the move ends at.
 * A move to Respeccing also dispatches the spec workflow, because a label edit
 * with the default token starts no workflow.
 *
 * The steps run in this order, and each step checks for its own result before
 * it acts:
 *
 * 1. Read the issue. A factory comment for this run holds a record of the
 *    decision. Without one, plan the event from the issue's current stage.
 * 2. Post the comment, unless this run's comment exists.
 * 3. Dispatch the spec workflow, when the move ends at Respeccing.
 * 4. Edit the labels, last, because the new stage shows that the move is done.
 *
 * What stays behind when a step fails:
 *
 * - Step 1 fails: nothing changes.
 * - Step 2 fails: nothing changes, and a rerun decides again from the stage.
 * - Step 3 fails: the comment stays and the labels don't change. A rerun skips
 *   the comment, dispatches, and edits the labels.
 * - Step 4 fails: the comment and the dispatch stay. A rerun dispatches again
 *   and edits the labels. A crash can dispatch twice but never skips the
 *   dispatch.
 *
 * A rerun is safe because the comment names this run and the stage shows the
 * label edit. A rerun finishes the recorded decision only while the issue sits
 * at the stage that the decision started from. At any other stage, the move
 * already finished or a person moved the issue, so the rerun changes nothing.
 * A finished move reads both results and writes nothing. A failure from a
 * different run has no comment of its own, so it plans from the current stage.
 *
 * The dispatch comes before the label edit, so a job that dies between them
 * leaves a dispatched run at the old stage. That run waits in the spec
 * workflow's concurrency group behind the job that is still alive, and the
 * spec fetch job accepts both NeedsSpec and Respeccing, so it starts correctly
 * at either stage. The reverse order could skip the dispatch after a crash.
 *
 * Throws when the run has no comment and the event is illegal at the stage.
 */
export async function moveOnce(
  host: FactoryHost,
  input: { readonly number: number; readonly event: IssueEvent; readonly runUrl: string; readonly comment: (to: Stage) => string },
): Promise<void> {
  const { number, event, runUrl } = input;
  const issue = await host.issues.view(number);
  const from = recordedFrom(issue, event, runUrl);
  if (from !== undefined && from !== stageOf(issue.labels)) return;
  const planned = plan(issue.labels, event);
  if (planned === undefined) {
    throw new Error(`event "${event}" is illegal for issue #${number} at stage ${stageOf(issue.labels)}`);
  }
  if (from === undefined) {
    await host.issues.comment(number, `${input.comment(planned.to)}\n\n${recordOf(event, planned.from, planned.to, runUrl)}`);
  }
  if (planned.to === "Respeccing") {
    await host.dispatch(WORKFLOW_FILES.spec, { issue: String(number) });
  }
  if (planned.edit.add.length > 0 || planned.edit.remove.length > 0) {
    await host.issues.editLabels(number, planned.edit);
  }
}
