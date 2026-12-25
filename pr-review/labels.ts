// The one place that edits a pull request's labels in the review flow. It reads
// the live labels when it plans an edit and never takes labels from a caller, so
// a label that a person added while a job ran isn't overwritten (R-FACTORY-002).

import type { FactoryHost } from "../shared/host.ts";
import { LABELS } from "../shared/labels.ts";
import { needsHumanEdit, reviewEdit, type Door } from "../shared/lifecycle.ts";

/** Reports whether the pull request carries `door: one-way` right now. */
export async function isOneWayNow(host: FactoryHost, number: number): Promise<boolean> {
  return (await host.prs.view(number)).labels.includes(LABELS.doorOneWay);
}

/**
 * Sets the door and the human-review mark on the pull request. A live `door: one-way` label wins,
 * even when `door: two-way` is live too, because a door never lowers. Returns the door that the
 * pull request ends with.
 */
export async function applyReviewDoor(host: FactoryHost, number: number, door: Door): Promise<Door> {
  const labels = (await host.prs.view(number)).labels;
  const final: Door = door === "one-way" || labels.includes(LABELS.doorOneWay) ? "one-way" : "two-way";
  const edit = reviewEdit(labels, final, final === "one-way");
  if (edit.add.length > 0 || edit.remove.length > 0) {
    await host.prs.editLabels(number, edit);
  }
  return final;
}

/** Adds the human-review label when the live labels lack it. Never removes a label. */
export async function applyHumanReview(host: FactoryHost, number: number): Promise<void> {
  if (!(await host.prs.view(number)).labels.includes(LABELS.humanReview)) {
    await host.prs.editLabels(number, { add: [LABELS.humanReview], remove: [] });
  }
}

/** Hands the pull request to a person with the needs-human label, unless it already carries it. */
export async function applyNeedsHuman(host: FactoryHost, number: number): Promise<void> {
  const edit = needsHumanEdit((await host.prs.view(number)).labels);
  if (edit.add.length > 0) {
    await host.prs.editLabels(number, edit);
  }
}
