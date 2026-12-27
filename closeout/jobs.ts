// The label move of the closeout flow's one job. factory-closeout.yml runs the job,
// with no model, when a pull request closes. A merged agent pull request finishes its
// issue; one closed without merging blocks its issue for a person. Any other pull
// request has no issue to move.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { issueOfBranch } from "../shared/branch.ts";
import type { FactoryHost } from "../shared/host.ts";
import { applyEvent } from "../shared/issue.ts";
import { stageOf } from "../shared/lifecycle.ts";
import { loadMessages, type Message } from "../shared/messages.ts";

/** Renders the entries of `closeout/messages.json`, the text that the closeout job posts. The file loads on use. */
const closeoutMessage: Message = (key, values) => loadMessages(join(dirname(fileURLToPath(import.meta.url)), "messages.json"))(key, values);

/** Moves the pull request's issue off the pr-open stage. Returns what it did, for the log. */
export async function closeout(host: FactoryHost, input: { readonly prNumber: number; readonly branch: string; readonly merged: boolean }): Promise<string> {
  const issueNumber = issueOfBranch(input.branch);
  if (issueNumber === undefined) {
    return `pull request #${input.prNumber} isn't an agent pull request`;
  }
  // Agent pull requests for one issue share a branch name. Leave the labels alone unless this is the current one.
  const open = await host.prs.openForBranch(input.branch);
  if (open.some((number) => number !== input.prNumber)) {
    return `another pull request is open for issue #${issueNumber}`;
  }
  const issue = await host.issues.view(issueNumber);
  if (stageOf(issue.labels) !== "PrOpen") {
    return `issue #${issueNumber} is at stage ${stageOf(issue.labels)}`;
  }
  // Render the comment first, so a broken catalog fails before the issue moves.
  const comment = input.merged ? undefined : closeoutMessage("comment.closed", { pr: input.prNumber });
  await applyEvent(host, issueNumber, input.merged ? "pr-merged" : "pr-closed");
  if (comment !== undefined) {
    await host.issues.comment(issueNumber, comment);
  }
  return `issue #${issueNumber} closed out`;
}
