// The comment that specApply leaves on the origin issue: the spec is written,
// what split off, and what a person must look at. It reads links but never
// writes one (R-FACTORY-005).

import type { FactoryHost, LinkedIssue } from "../shared/host.ts";
import { storiesOf } from "../shared/relationships.ts";

/** The note at the start of each extra Spec's body that names the issue it split from. */
export function splitNote(origin: number): string {
  return `Split from #${origin}.`;
}

/** Reports whether `body` is an extra Spec that split from issue `origin`. */
export function isSplitFrom(origin: number, body: string): boolean {
  return body.includes(splitNote(origin));
}

/** Joins issue numbers as "#1", "#1 and #2", or "#1, #2, and #3". */
export function issueList(numbers: readonly number[]): string {
  const refs = numbers.map((number) => `#${number}`);
  return refs.length <= 2 ? refs.join(" and ") : `${refs.slice(0, -1).join(", ")}, and ${refs.at(-1) ?? ""}`;
}

/** Returns `singular` when `list` holds one item, and `plural` otherwise. */
function pluralize(list: readonly unknown[], singular: string, plural: string): string {
  return list.length === 1 ? singular : plural;
}

/** What specApply knows when it writes the comment. */
export interface SpecCommentInput {
  /** The issue that the spec was written into. */
  readonly origin: number;
  /** The extra Specs that this run produced, in spec order. */
  readonly opened: readonly number[];
  /** The open Candidates, read before this run opened any issue. */
  readonly openCandidates: readonly { readonly number: number; readonly body: string }[];
  /** One line for each link that writeLinks skipped or failed to write. */
  readonly skipped: readonly string[];
  /** The issues that hold a Spec, each with the Stories that this run opened or rewrote. */
  readonly parents: readonly { readonly number: number; readonly stories: readonly number[] }[];
}

/** Builds the comment that tells a person the spec is written, what split off, and which links need a look. */
export async function specCommentText(host: FactoryHost, input: SpecCommentInput): Promise<string> {
  const { opened, skipped } = input;
  const split = opened.length === 0 ? "" : ` The change spans several scopes, so the factory opened one spec per other scope: ${issueList(opened)}. Each one waits for this issue.`;
  const origin = await originNote(host, input);
  const links = skipped.length === 0 ? "" : `\n\nThe factory didn't write these links:\n\n${skipped.map((line) => `- ${line}`).join("\n")}`;
  return `The specifier wrote a spec into this issue.${split}${origin} Review it. To start the implementer, add the implement label.${links}`;
}

/**
 * Names what a person must look at on the origin, and adds no links for it.
 * An extra Spec from an earlier run that this run no longer produces stays
 * open for a person to close. On a split, the origin's other Dependents are
 * named, so a person decides whether each must also wait for a new spec. A
 * failed read of the Dependents becomes a note, not a failed job, and the
 * stale extra Specs found among the open Candidates are still named. A Story
 * that an earlier run opened and this run no longer produces stays open and
 * linked, and is named the same way.
 */
async function originNote(host: FactoryHost, input: SpecCommentInput): Promise<string> {
  const { origin, opened, openCandidates } = input;
  const isSplit = (other: { readonly body: string }): boolean => isSplitFrom(origin, other.body);
  let blocking: LinkedIssue[] | undefined;
  let readFailure = "";
  try {
    blocking = (await host.issues.blocking(origin)).filter((other) => other.state === "open");
  } catch (error) {
    readFailure = ` The factory couldn't read the issues that wait for this issue: ${error instanceof Error ? error.message : String(error)}.`;
  }
  const dropped: number[] = [];
  let storyReadFailure = "";
  for (const parent of input.parents) {
    try {
      dropped.push(...(await storiesOf(host, parent.number)).map((story) => story.number).filter((number) => !parent.stories.includes(number)));
    } catch (error) {
      storyReadFailure += ` The factory couldn't read the Stories of #${parent.number}: ${error instanceof Error ? error.message : String(error)}.`;
    }
  }
  const stale = [...new Set([...openCandidates, ...(blocking ?? [])].filter(isSplit).map((other) => other.number))].filter((number) => !opened.includes(number));
  const dependents = opened.length === 0 || blocking === undefined ? [] : blocking.filter((other) => !isSplit(other)).map((other) => other.number);
  const staleText =
    stale.length === 0
      ? ""
      : ` This run no longer produces ${issueList(stale)}, so ${pluralize(stale, "it stays", "they stay")} open. Close ${pluralize(stale, "it", "each one")} that the change no longer needs.`;
  const droppedText =
    dropped.length === 0
      ? ""
      : ` This run no longer produces the ${pluralize(dropped, "Story", "Stories")} ${issueList(dropped)}, so ${pluralize(dropped, "it stays", "they stay")} open and linked. Close ${pluralize(dropped, "it", "each one")} that the change no longer needs.`;
  const dependentsText =
    dependents.length === 0
      ? ""
      : ` ${issueList(dependents)} ${pluralize(dependents, "waits", "wait")} for this issue. The factory added no links for ${pluralize(dependents, "it", "them")}, so decide whether ${pluralize(dependents, "it", "each")} must also wait for a new spec.`;
  return `${staleText}${droppedText}${dependentsText}${readFailure}${storyReadFailure}`;
}
