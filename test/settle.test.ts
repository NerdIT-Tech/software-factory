import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { settleParents } from "../implement/settle.ts";
import type { CloseReason } from "../shared/host.ts";
import { applyEvent } from "../shared/issue.ts";
import { LABELS } from "../shared/labels.ts";
import { EVENT_ACTOR, STAGES, stageOf, transition } from "../shared/lifecycle.ts";
import { specBaseMarker, STORY_MARKER } from "../shared/relationships.ts";
import { FakeHost } from "./fake-host.ts";

const SPEC = `${specBaseMarker("abc1234")}\n## Problem statement\nx\n`;

function parent(host: FakeHost, labels: string[] = [LABELS.candidate], state: "open" | "closed" = "open"): number {
  return host.addIssue({ title: "The Parent", body: SPEC, labels, state });
}

/** Adds a Story of `parentNumber` that is open, or closed for `reason`. */
function story(host: FakeHost, parentNumber: number, title: string, reason?: CloseReason, marked = true): number {
  const number = host.addIssue({
    title,
    body: marked ? `${STORY_MARKER}\n${SPEC}` : "A sub-issue",
    ...(reason === undefined ? {} : { state: "closed" as const, closeReason: reason }),
  });
  host.parentStore.set(number, parentNumber);
  return number;
}

/** Everything that one run of the job can change on the issues. */
function observe(host: FakeHost): string {
  return JSON.stringify([...host.issueStore.values()]);
}

describe("the settle job", () => {
  it("closes a Parent as completed, clears its labels, and comments once, when every Story closed and one completed", async () => {
    const host = new FakeHost();
    const number = parent(host);
    const first = story(host, number, "First Story", "completed");
    const second = story(host, number, "Second Story", "completed");

    await settleParents(host);

    assert.equal(host.issue(number).state, "closed");
    assert.equal(host.issue(number).closeReason, "completed");
    assert.equal(stageOf(host.issue(number).labels), "Untracked");
    assert.deepEqual(host.issue(number).labels, []);
    assert.equal(host.issue(number).comments.length, 1);
    assert.match(host.issue(number).comments[0] ?? "", new RegExp(`#${first} First Story: completed`));
    assert.match(host.issue(number).comments[0] ?? "", new RegExp(`#${second} Second Story: completed`));
  });

  it("settles a Blocked Parent whose Stories closed as completed and as not planned", async () => {
    const host = new FakeHost();
    const number = parent(host, [LABELS.candidate, LABELS.blocked]);
    const done = story(host, number, "Built Story", "completed");
    const dropped = story(host, number, "Dropped Story", "not_planned");

    await settleParents(host);

    assert.equal(host.issue(number).state, "closed");
    assert.equal(host.issue(number).closeReason, "completed");
    assert.deepEqual(host.issue(number).labels, []);
    assert.equal(host.issue(number).comments.length, 1);
    assert.match(host.issue(number).comments[0] ?? "", new RegExp(`#${done} Built Story: completed`));
    assert.match(host.issue(number).comments[0] ?? "", new RegExp(`#${dropped} Dropped Story: not planned`));
  });

  it("blocks a Specced Parent, and keeps it open, when every Story closed as not planned or as a duplicate", async () => {
    const host = new FakeHost();
    const number = parent(host);
    const first = story(host, number, "First Story", "not_planned");
    const second = story(host, number, "Second Story", "duplicate");

    await settleParents(host);

    assert.equal(host.issue(number).state, "open");
    assert.equal(stageOf(host.issue(number).labels), "Blocked");
    assert.equal(host.issue(number).comments.length, 1);
    const comment = host.issue(number).comments[0] ?? "";
    assert.match(comment, new RegExp(`#${first} First Story: not planned`));
    assert.match(comment, new RegExp(`#${second} Second Story: duplicate`));
    assert.match(comment, /close the Parent as not planned/);
    assert.match(comment, /open a new Candidate/);
  });

  it("leaves a Parent with an open Story, a closed Parent, a Spec with no Stories, and an unmarked sub-issue unchanged", async () => {
    const host = new FakeHost();
    const withOpen = parent(host);
    story(host, withOpen, "Done Story", "completed");
    story(host, withOpen, "Open Story");
    const closed = parent(host, [LABELS.candidate], "closed");
    story(host, closed, "Done Story", "completed");
    parent(host);
    const unmarked = parent(host);
    story(host, unmarked, "Plain sub-issue", "completed", false);
    const before = observe(host);

    await settleParents(host);

    assert.equal(observe(host), before);
  });

  it("closes and comments on a Parent at any other stage, and keeps its labels", async () => {
    const host = new FakeHost();
    const queued = parent(host, [LABELS.candidate, LABELS.implement]);
    story(host, queued, "Built Story", "completed");
    const dropped = parent(host, [LABELS.candidate, LABELS.implement]);
    story(host, dropped, "Dropped Story", "not_planned");

    await settleParents(host);

    assert.equal(host.issue(queued).state, "closed");
    assert.equal(host.issue(queued).closeReason, "completed");
    assert.deepEqual(host.issue(queued).labels, [LABELS.candidate, LABELS.implement]);
    assert.equal(host.issue(queued).comments.length, 1);
    assert.equal(host.issue(dropped).state, "open");
    assert.deepEqual(host.issue(dropped).labels, [LABELS.candidate, LABELS.implement]);
    assert.equal(host.issue(dropped).comments.length, 0);
  });

  it("changes nothing on a second run after a Parent closed as completed", async () => {
    const host = new FakeHost();
    const number = parent(host);
    story(host, number, "Built Story", "completed");
    await settleParents(host);
    const once = observe(host);

    await settleParents(host);

    assert.equal(observe(host), once);
    assert.equal(host.issue(number).comments.length, 1);
  });

  it("changes nothing on a second run after a Parent moved to Blocked", async () => {
    const host = new FakeHost();
    const number = parent(host);
    story(host, number, "Dropped Story", "not_planned");
    await settleParents(host);
    const once = observe(host);

    await settleParents(host);

    assert.equal(observe(host), once);
    assert.equal(host.issue(number).comments.length, 1);
  });

  it("fails the run when a relationship read fails", async () => {
    const host = new FakeHost();
    const number = parent(host);
    story(host, number, "Built Story", "completed");
    host.failRelationshipReads = true;

    await assert.rejects(settleParents(host), /relationship read failed/);
  });

  it("reads no relationship of a Candidate or Blocked issue that can't be a Parent", async () => {
    const host = new FakeHost();
    host.addIssue({ title: "No Spec", body: "x", labels: [LABELS.candidate] });
    host.addIssue({ title: "A Story", body: `${STORY_MARKER}\n${SPEC}`, labels: [LABELS.candidate, LABELS.blocked] });
    host.failRelationshipReads = true;
    const before = observe(host);

    await settleParents(host);

    assert.equal(observe(host), before);
  });
});

describe("the parent events", () => {
  const LEGAL: Record<string, readonly string[]> = { "parent-done": ["Specced", "Blocked"], "parent-dropped": ["Specced"] };

  for (const [event, legal] of Object.entries(LEGAL)) {
    it(`reports ${event} as the system's, and refuses it at every stage but ${legal.join(" and ")}`, () => {
      assert.equal((EVENT_ACTOR as Record<string, string>)[event], "system");
      for (const stage of STAGES) {
        assert.equal(transition(stage, event as keyof typeof EVENT_ACTOR) !== undefined, legal.includes(stage), `${event} at ${stage}`);
      }
    });
  }

  it("refuses parent-done on an Untracked issue", async () => {
    const host = new FakeHost();
    const number = host.addIssue({ title: "x", body: "x" });
    await assert.rejects(applyEvent(host, number, "parent-done"), /illegal/);
  });
});
