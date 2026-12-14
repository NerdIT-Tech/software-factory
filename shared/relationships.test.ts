// The shared reading of an issue's blocked-by and sub-issue links
// (R-FACTORY-005), through the fake host.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FakeHost } from "../test/fake-host.ts";
import { STORY_MARKER, isSpecBody, relationshipState, specBaseMarker, storiesOf } from "./relationships.ts";

const SPEC = "<!-- spec-base: abc1234 -->\n## Problem\n\nA spec.";
const STORY = `${STORY_MARKER}\n## User story\n\nOne story.`;

describe("specBaseMarker", () => {
  it("writes the marker that isSpecBody reads", () => {
    assert.equal(isSpecBody(`${specBaseMarker("abc1234")}\n## Problem\n\nA spec.`), true);
  });
});

describe("storiesOf", () => {
  it("returns the direct sub-issues that carry the Story marker, open or closed, and no other sub-issue", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "spec", body: "text" });
    const open = host.addIssue({ title: "open story", body: STORY });
    const done = host.addIssue({ title: "done story", body: STORY, state: "closed" });
    const other = host.addIssue({ title: "a person's sub-issue", body: "text" });
    const grandchild = host.addIssue({ title: "grandchild", body: STORY });
    for (const child of [open, done, other]) await host.issues.addSubIssue(parent, child);
    await host.issues.addSubIssue(open, grandchild);
    assert.deepEqual((await storiesOf(host, parent)).map((story) => story.number), [open, done]);
  });
});

describe("relationshipState", () => {
  it("returns none for an issue with no links", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "plain", body: "text" });
    assert.deepEqual(await relationshipState(host, issue), { kind: "none" });
  });

  it("returns Waiting with the open Blockers", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "waits", body: "text" });
    const open = host.addIssue({ title: "open blocker", body: "" });
    const done = host.addIssue({ title: "done blocker", body: "", state: "closed", closeReason: "completed" });
    await host.issues.addBlockedBy(issue, open);
    await host.issues.addBlockedBy(issue, done);
    const state = await relationshipState(host, issue);
    assert.equal(state.kind, "waiting");
    assert.deepEqual(state.kind === "waiting" && state.blockers.map((blocker) => blocker.number), [open]);
  });

  it("returns none when every Blocker closed as completed", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "clear", body: "text" });
    const done = host.addIssue({ title: "done", body: "", state: "closed", closeReason: "completed" });
    await host.issues.addBlockedBy(issue, done);
    assert.deepEqual(await relationshipState(host, issue), { kind: "none" });
  });

  it("returns a Broken dependency for a Blocker closed as not planned or a duplicate, with how it closed", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "broken", body: "text" });
    const dropped = host.addIssue({ title: "dropped", body: "", state: "closed", closeReason: "not_planned" });
    const duplicate = host.addIssue({ title: "duplicate", body: "", state: "closed", closeReason: "duplicate" });
    const open = host.addIssue({ title: "open", body: "" });
    for (const blocker of [dropped, duplicate, open]) await host.issues.addBlockedBy(issue, blocker);
    const state = await relationshipState(host, issue);
    assert.equal(state.kind, "broken");
    assert.deepEqual(
      state.kind === "broken" && state.blockers.map((blocker) => (blocker.state === "unreadable" ? "unreadable" : `${blocker.number} ${blocker.closeReason}`)),
      [`${dropped} not_planned`, `${duplicate} duplicate`],
    );
  });

  it("returns a Broken dependency for a Blocker it can't read", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "broken", body: "text" });
    host.addUnreadableBlocker(issue);
    const state = await relationshipState(host, issue);
    assert.equal(state.kind, "broken");
    assert.deepEqual(state.kind === "broken" && state.blockers.map((blocker) => blocker.state), ["unreadable"]);
  });

  it("returns Parent with its Stories, ignoring sub-issues without the Story marker", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "spec", body: SPEC });
    const story = host.addIssue({ title: "story", body: STORY });
    const other = host.addIssue({ title: "a person's sub-issue", body: "text" });
    await host.issues.addSubIssue(parent, story);
    await host.issues.addSubIssue(parent, other);
    const state = await relationshipState(host, parent);
    assert.equal(state.kind, "parent");
    assert.deepEqual(state.kind === "parent" && state.stories.map((entry) => entry.number), [story]);
  });

  it("ignores sub-issue links on an issue whose body isn't a Spec", async () => {
    const host = new FakeHost();
    const notSpec = host.addIssue({ title: "note", body: "text" });
    const child = host.addIssue({ title: "story-like", body: STORY });
    await host.issues.addSubIssue(notSpec, child);
    assert.deepEqual(await relationshipState(host, notSpec), { kind: "none" });
    assert.deepEqual(await relationshipState(host, child), { kind: "none" });
  });

  it("ignores a Spec's sub-issues when none is a Story", async () => {
    const host = new FakeHost();
    const spec = host.addIssue({ title: "spec", body: SPEC });
    await host.issues.addSubIssue(spec, host.addIssue({ title: "other", body: "text" }));
    assert.deepEqual(await relationshipState(host, spec), { kind: "none" });
  });

  it("returns Story with its Parent", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "spec", body: SPEC });
    const story = host.addIssue({ title: "story", body: STORY });
    await host.issues.addSubIssue(parent, story);
    const state = await relationshipState(host, story);
    assert.equal(state.kind, "story");
    assert.equal(state.kind === "story" && state.parent.number, parent);
  });

  it("counts a Parent's Blockers as its Story's Blockers", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "spec", body: SPEC });
    const story = host.addIssue({ title: "story", body: STORY });
    const blocker = host.addIssue({ title: "blocker", body: "" });
    await host.issues.addSubIssue(parent, story);
    await host.issues.addBlockedBy(parent, blocker);
    const state = await relationshipState(host, story);
    assert.equal(state.kind, "waiting");
    assert.deepEqual(state.kind === "waiting" && [state.blockers.map((entry) => entry.number), state.parent?.number], [[blocker], parent]);
  });

  it("returns Parent for a Parent that has Blockers, since no one implements it directly", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "spec", body: SPEC });
    const story = host.addIssue({ title: "story", body: STORY });
    await host.issues.addSubIssue(parent, story);
    await host.issues.addBlockedBy(parent, host.addIssue({ title: "blocker", body: "" }));
    assert.equal((await relationshipState(host, parent)).kind, "parent");
  });

  it("matches the repository without regard to case, as GitHub does", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "spec", body: SPEC });
    const story = host.addIssue({ title: "story", body: STORY });
    await host.issues.addSubIssue(parent, story);
    const shout = <T extends { repository: string }>(issue: T): T => ({ ...issue, repository: issue.repository.toUpperCase() });
    const { parent: readParent, subIssues: readSubIssues } = host.issues;
    host.issues.parent = async (number) => {
      const link = await readParent(number);
      return link === undefined ? undefined : shout(link);
    };
    host.issues.subIssues = async (number) => (await readSubIssues(number)).map(shout);
    assert.equal((await relationshipState(host, story)).kind, "story");
    assert.equal((await relationshipState(host, parent)).kind, "parent");
  });

  it("counts only one level, so a sub-issue of a Story is never a Story", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "spec", body: SPEC });
    const story = host.addIssue({ title: "story", body: `${STORY_MARKER}\n${SPEC}` });
    const nested = host.addIssue({ title: "nested", body: STORY });
    await host.issues.addSubIssue(parent, story);
    await host.issues.addSubIssue(story, nested);
    assert.equal((await relationshipState(host, story)).kind, "story");
    assert.deepEqual(await relationshipState(host, nested), { kind: "none" });
  });

  it("fails when a read fails, so an unreadable parent never counts as no parent", async () => {
    const host = new FakeHost();
    const story = host.addIssue({ title: "story", body: STORY });
    host.failRelationshipReads = true;
    await assert.rejects(relationshipState(host, story));
  });
});

describe("the fake host's link writes", () => {
  it("lists what an issue blocks, its parent, and its sub-issues", async () => {
    const host = new FakeHost();
    const parent = host.addIssue({ title: "spec", body: SPEC });
    const child = host.addIssue({ title: "story", body: STORY });
    const blocked = host.addIssue({ title: "blocked", body: "" });
    await host.issues.addSubIssue(parent, child);
    await host.issues.addBlockedBy(blocked, child);
    assert.deepEqual((await host.issues.blocking(child)).map((entry) => entry.number), [blocked]);
    assert.equal((await host.issues.parent(child))?.number, parent);
    assert.equal(await host.issues.parent(parent), undefined);
    assert.deepEqual((await host.issues.subIssues(parent)).map((entry) => entry.number), [child]);
  });

  it("refuses to move a sub-issue to another parent, because the factory never changes a link", async () => {
    const host = new FakeHost();
    const first = host.addIssue({ title: "one", body: SPEC });
    const second = host.addIssue({ title: "two", body: SPEC });
    const child = host.addIssue({ title: "story", body: STORY });
    await host.issues.addSubIssue(first, child);
    await assert.rejects(host.issues.addSubIssue(second, child));
  });
});
